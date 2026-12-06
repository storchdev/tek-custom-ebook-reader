<script lang="ts"></script>

<section class="app-dialog p-6">
  <h2 class="mb-4 text-lg font-semibold"><slot name="header" /></h2>
  <slot name="content" />
  <footer class="flex flex-wrap items-center justify-end gap-2 pt-6">
    <slot name="footer" />
  </footer>
</section>
