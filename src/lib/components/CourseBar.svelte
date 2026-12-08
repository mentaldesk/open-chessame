<script lang="ts">
	import type { CourseStay } from '#lib/server/games.ts';
	import { movesText } from '../levels.ts';

	let { stay, max }: { stay: CourseStay | null; max: number } = $props();

	const to = $derived(stay ? Math.ceil(stay.plies / 2) : 0);
	const title = $derived.by(() => {
		if (!stay) return '';
		const followed = stay.plies ? `Followed the ${stay.course} course to move ${to}` : `Reached the ${stay.course} course by another move order`;
		if (!stay.left) return `${followed}, and the game ended still in it.`;
		return `${followed}. ${stay.left.byMe ? 'You' : 'Your opponent'} left it with ${movesText([stay.left.san], stay.plies)}.`;
	});
</script>

{#if stay}
	<span class="stay" {title}>
		<span class="track"><span class="fill" style:width="{(100 * stay.plies) / max}%"></span></span>
		<span class="n">{to}</span>
	</span>
{:else}
	<span class="muted">—</span>
{/if}

<style>
	.stay {
		display: flex;
		align-items: center;
		gap: 6px;
	}
	.track {
		width: 60px;
		height: 8px;
		border-radius: 4px;
		background: var(--hover);
		overflow: hidden;
	}
	.fill {
		display: block;
		height: 100%;
		border-radius: 4px;
		background: var(--trunk);
	}
	.n {
		font-size: 12px;
		font-variant-numeric: tabular-nums;
		color: var(--muted);
		min-width: 1.5em;
	}
</style>
