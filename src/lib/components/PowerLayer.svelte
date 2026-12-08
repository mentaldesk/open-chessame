<script lang="ts">
	import { type PowerMap, badges } from '../power.ts';
	import { cellStyle } from './cells.ts';

	interface Props {
		map: PowerMap;
		orientation: 'white' | 'black';
		you: 'white' | 'black';
		hovered?: number;
	}
	let { map, orientation, you, hovered }: Props = $props();

	const list = $derived(badges(map));
	const rings = $derived(
		hovered === undefined ? [] : (['white', 'black'] as const).flatMap((c) => map.attackers[c][hovered!].map((a) => ({ square: a.from, mine: c === you })))
	);
</script>

<div class="layer" aria-hidden="true">
	{#if hovered !== undefined}
		<span class="cell target" style={cellStyle(hovered, orientation)}></span>
		{#each rings as r (r.square)}
			<span class="cell ring" class:mine={r.mine} style={cellStyle(r.square, orientation)}></span>
		{/each}
	{/if}
	{#each list as b (b.square)}
		<span class="cell" style={cellStyle(b.square, orientation)}><span class="badge" class:won={b.winnable}>{b.attackers}v{b.defenders}</span></span>
	{/each}
</div>

<style>
	.layer {
		position: absolute;
		inset: 0;
		pointer-events: none;
		z-index: 3;
	}
	.cell {
		position: absolute;
		width: 12.5%;
		height: 12.5%;
	}
	.target {
		box-shadow: inset 0 0 0 0.4cqw rgba(255, 255, 255, 0.9), inset 0 0 0 0.7cqw rgba(0, 0, 0, 0.45);
	}
	.ring::after {
		content: '';
		position: absolute;
		inset: 6%;
		border-radius: 50%;
		border: 0.7cqw dashed var(--them);
	}
	.ring.mine::after {
		border: 0.7cqw solid var(--you);
	}
	.badge {
		position: absolute;
		right: 2%;
		bottom: 2%;
		font: 700 max(9px, 2.2cqw)/1 var(--body);
		padding: 0.45cqw 0.9cqw;
		border-radius: 40% 55% 45% 50% / 55% 45% 55% 45%;
		background: radial-gradient(circle at 35% 30%, #f4efe2, #b9b2a0);
		color: #1e1b16;
		box-shadow: 0 0.3cqw 0.6cqw rgb(0 0 0 / 0.6);
	}
	.badge.won {
		background: radial-gradient(circle at 35% 30%, #ffb69e, var(--won));
		color: #fff;
	}
</style>
