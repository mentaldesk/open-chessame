<script lang="ts">
	import { onMount } from 'svelte';

	let factor = $state<number>();

	onMount(() => {
		const desktop = window.desktop;
		if (!desktop) return;
		void desktop.zoom().then((f) => (factor = f));
		return desktop.onZoom((f) => (factor = f));
	});
</script>

{#if factor}
	<span class="zoom" role="group" aria-label="Zoom">
		<button onclick={() => window.desktop?.zoom(-1)} title="Zoom out" aria-label="Zoom out">−</button>
		<button class="level" onclick={() => window.desktop?.zoom(0)} title="Back to actual size">{Math.round(factor * 100)}%</button>
		<button onclick={() => window.desktop?.zoom(1)} title="Zoom in" aria-label="Zoom in">+</button>
	</span>
{/if}

<style>
	.zoom {
		display: flex;
		gap: 2px;
	}
	button {
		font-size: 13px;
		padding: 3px 8px;
		min-width: 26px;
	}
	.level {
		min-width: 50px;
	}
</style>
