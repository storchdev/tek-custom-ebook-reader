<script lang="ts">
  import { faPercent } from '@fortawesome/free-solid-svg-icons';
  import Fa from 'svelte-fa';
  import Popover from '../popover/popover.svelte';
  import SettingsDimensionContent from './settings-dimension-content.svelte';

  export let isFirstDimension = false;
  export let isVertical = false;
  export let dimensionValue = 0;
</script>

<Popover>
  <span slot="icon" class="settings-icon-action" title="Set as a share of the screen">
    <Fa icon={faPercent} />
  </span>
  <SettingsDimensionContent slot="content" {isFirstDimension} {isVertical} bind:dimensionValue />
</Popover>
