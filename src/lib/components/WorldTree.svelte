<script lang="ts">
	import type { EdgeState, WorldTreeView } from '#lib/server/campaign.ts';

	let { tree }: { tree: WorldTreeView } = $props();

	const WIDTH = 920;
	const HEIGHT = 600;
	const CX = WIDTH / 2;
	const CY = 420;
	const R = 380;

	const px = (n: number) => CX + R * tree.nodes[n][0];
	const py = (n: number) => CY + R * tree.nodes[n][1];
	const polar = (n: number) => ({ a: Math.atan2(tree.nodes[n][0], -tree.nodes[n][1]), r: Math.hypot(...tree.nodes[n]) });

	function path(from: number, to: number) {
		const f = polar(from);
		const t = polar(to);
		const mid = (R * (f.r + t.r)) / 2;
		const fa = f.r ? f.a : t.a;
		const at = (a: number) => `${(CX + mid * Math.sin(a)).toFixed(1)} ${(CY - mid * Math.cos(a)).toFixed(1)}`;
		return `M${px(from).toFixed(1)} ${py(from).toFixed(1)}C${at(fa)} ${at(t.a)} ${px(to).toFixed(1)} ${py(to).toFixed(1)}`;
	}

	const order: EdgeState[] = ['fog', 'bud', 'grown', 'thorn', 'wilting', 'next'];
	const edges = $derived(
		tree.edges
			.map(([from, to, state]) => ({ d: path(from, to), state, width: state === 'fog' || state === 'bud' ? 0.7 : 0.9 + 4.2 * (1 - polar(from).r) ** 2 }))
			.sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state)),
	);
</script>

<div class="tree">
	<svg viewBox="0 0 {WIDTH} {HEIGHT}" role="img" aria-label="The opening's lines as a tree">
		<path class="trunk" d="M{CX - 16} {HEIGHT}C{CX - 8} {HEIGHT - 70} {CX - 5} {CY + 60} {CX} {CY}C{CX + 5} {CY + 60} {CX + 8} {HEIGHT - 70} {CX + 16} {HEIGHT}Z" />
		<text class="label" x={CX} y={HEIGHT - 14} text-anchor="middle">{tree.trunk}</text>
		{#each edges as e, i (i)}
			<path class="edge {e.state}" d={e.d} style:stroke-width={e.width} />
		{/each}
		{#each tree.leaves as l, i (i)}
			{#if l.tend}
				<a href={l.tend} aria-label="{l.text}: wilting, tend it"><title>{l.text}: wilting, tend it</title><circle class="leaf wilting" cx={px(l.node)} cy={py(l.node)} r="4.5" /></a>
			{:else}
				<circle class="leaf {l.state}" cx={px(l.node)} cy={py(l.node)} r={l.state === 'next' ? 5 : 3}><title>{l.text}</title></circle>
			{/if}
		{/each}
		<circle class="root" cx={CX} cy={CY} r="6" />
	</svg>
</div>

<style>
	.tree {
		border-radius: 10px;
		overflow: hidden;
		background: linear-gradient(rgb(7 16 18 / 0.8), rgb(7 16 18 / 0.86)), url(/theme/tree.webp) center 30% / cover no-repeat;
	}
	svg {
		width: 100%;
		display: block;
	}
	.trunk {
		fill: #5b432b;
		stroke: #8a6236;
		stroke-width: 1.5;
	}
	.root {
		fill: #2a2016;
		stroke: var(--m5);
		stroke-width: 2;
	}
	.label {
		font: 700 13px var(--label);
		fill: var(--ink);
		paint-order: stroke;
		stroke: #071012;
		stroke-width: 4px;
	}
	.edge {
		fill: none;
		stroke-linecap: round;
	}
	.fog {
		stroke: rgb(236 228 208 / 0.17);
	}
	.bud {
		stroke: rgb(124 195 95 / 0.45);
		stroke-dasharray: 2 3;
	}
	.grown {
		stroke: #a37a4c;
	}
	.thorn {
		stroke: var(--blunder);
	}
	.edge.wilting {
		stroke: var(--wilt);
	}
	.edge.next {
		stroke: var(--main);
		stroke-width: 2.2px !important;
		filter: drop-shadow(0 0 3px rgb(124 195 95 / 0.9));
	}
	.leaf.grown {
		fill: var(--m3);
	}
	.leaf.wilting {
		fill: var(--wilt);
		stroke: #3d2f14;
		stroke-width: 1;
		cursor: pointer;
	}
	a:hover .leaf.wilting {
		stroke: var(--ink);
	}
	.leaf.next {
		fill: rgb(124 195 95 / 0.4);
		stroke: var(--main);
		stroke-width: 1.5;
		animation: pulse 2.4s ease-in-out infinite;
		transform-box: fill-box;
		transform-origin: center;
	}
	@keyframes pulse {
		50% {
			opacity: 0.4;
			transform: scale(1.4);
		}
	}
</style>
