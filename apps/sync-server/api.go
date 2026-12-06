package main

// The reader's extra API, served behind the same basic auth as the WebDAV share at
// <prefix>.ttu-api/ so it works with the Server URL the reader already knows (and
// under a reverse proxy that only forwards the WebDAV path):
//
//	GET  <prefix>.ttu-api/info                -> what this server offers
//	POST <prefix>.ttu-api/dict/lookup         {"terms": [...]} -> {"entries": {term: [...]}}
//	GET  <prefix>.ttu-api/library             -> {"files": [{path, size, modified}]}
//	GET  <prefix>.ttu-api/library/<path>      -> the book file
//
// The path is not part of the data directory, so WebDAV listings never show it.

import (
	"encoding/json"
	"io/fs"
	"net/http"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"sort"
	"strings"
)

const apiDir = ".ttu-api/"

type api struct {
	dict       *dictService
	libraryDir string
}

var bookExtensions = map[string]bool{".epub": true, ".htmlz": true, ".txt": true}

func (a *api) serve(w http.ResponseWriter, r *http.Request, sub string) {
	w.Header().Set("Cache-Control", "no-store")
	switch {
	case sub == "info" && r.Method == http.MethodGet:
		d, loading, loadErr := a.dict.get()
		info := map[string]any{"library": a.libraryDir != ""}
		dict := map[string]any{"ready": d != nil, "loading": loading}
		if d != nil {
			dict["titles"] = d.titles
		}
		if loadErr != "" {
			dict["error"] = loadErr
		}
		info["dictionary"] = dict
		writeJSON(w, http.StatusOK, info)

	case sub == "dict/lookup" && r.Method == http.MethodPost:
		a.dict.serveLookup(w, r.Body)

	case sub == "library" && r.Method == http.MethodGet:
		if a.libraryDir == "" {
			writeJSON(w, http.StatusNotFound, map[string]string{"error": "no library configured (start the server with -library)"})
			return
		}
		files, err := listLibrary(a.libraryDir)
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"files": files})

	case strings.HasPrefix(sub, "library/") && (r.Method == http.MethodGet || r.Method == http.MethodHead):
		a.serveBook(w, r, strings.TrimPrefix(sub, "library/"))

	default:
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "not found"})
	}
}

type libraryFile struct {
	Path     string `json:"path"`
	Size     int64  `json:"size"`
	Modified int64  `json:"modified"`
}

// listLibrary finds every epub/htmlz/txt below dir (following no symlinked folders,
// skipping hidden files and folders).
func listLibrary(dir string) ([]libraryFile, error) {
	files := []libraryFile{}
	err := filepath.WalkDir(dir, func(p string, entry fs.DirEntry, err error) error {
		if err != nil {
			return nil // unreadable entries are skipped, not fatal
		}
		name := entry.Name()
		if p != dir && strings.HasPrefix(name, ".") {
			if entry.IsDir() {
				return filepath.SkipDir
			}
			return nil
		}
		if entry.IsDir() || !bookExtensions[strings.ToLower(filepath.Ext(name))] {
			return nil
		}
		info, err := entry.Info()
		if err != nil || !info.Mode().IsRegular() {
			return nil
		}
		rel, err := filepath.Rel(dir, p)
		if err != nil {
			return nil
		}
		files = append(files, libraryFile{Path: filepath.ToSlash(rel), Size: info.Size(), Modified: info.ModTime().UnixMilli()})
		return nil
	})
	sort.Slice(files, func(i, j int) bool { return strings.ToLower(files[i].Path) < strings.ToLower(files[j].Path) })
	return files, err
}

func (a *api) serveBook(w http.ResponseWriter, r *http.Request, rel string) {
	if a.libraryDir == "" {
		http.NotFound(w, r)
		return
	}
	clean := path.Clean("/" + rel)
	name := path.Base(clean)
	if strings.Contains(clean, "/.") || !bookExtensions[strings.ToLower(path.Ext(name))] {
		http.NotFound(w, r)
		return
	}
	// os.DirFS / http.Dir semantics: clean is rooted, so ".." cannot leave the library
	full := filepath.Join(a.libraryDir, filepath.FromSlash(clean))
	f, err := os.Open(full)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil || !info.Mode().IsRegular() {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Content-Disposition", "attachment; filename*=UTF-8''"+url.PathEscape(name))
	http.ServeContent(w, r, name, info.ModTime(), f)
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}
