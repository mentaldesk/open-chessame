<script lang="ts">
	import type { Overlays } from '../overlays.svelte.ts';

	let { overlays }: { overlays: Overlays } = $props();
</script>

<button aria-pressed={overlays.power} onclick={() => overlays.toggle('power')} title="Shade each square by who controls it and count the attackers and defenders of each piece">Power</button>
<button aria-pressed={overlays.tactics} onclick={() => overlays.toggle('tactics')} title="Mark pins and forks">Tactics</button>
