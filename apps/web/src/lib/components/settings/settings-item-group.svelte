<script lang="ts">
  export let title: string;
  export let tooltip = '';
  export let applyHeaderClasses = true;

  let expanded = false;
</script>

<section class="settings-item">
  <div class="settings-item-header">
    <div class="min-w-0">
      <h2 class="settings-item-title" class:text-base={applyHeaderClasses}>
        <span class="capitalize">{title}</span>
      </h2>
      {#if tooltip}
        <!-- svelte-ignore a11y-click-events-have-key-events a11y-no-noninteractive-element-interactions -->
        <p
          class="settings-item-description"
          class:settings-item-description--expanded={expanded}
          title={expanded ? '' : tooltip}
          on:click={() => (expanded = !expanded)}
        >
          {tooltip}
        </p>
      {/if}
    </div>
    <div class="settings-item-actions">
      <slot name="header" />
    </div>
  </div>
  <div class="settings-item-control">
    <slot />
  </div>
</section>
