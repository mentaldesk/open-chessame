<script lang="ts">
	import type { AtlasNode } from '#lib/server/atlas.ts';
	import { heat } from '#lib/heat.ts';
	import type { Tally } from '#lib/types.ts';

	interface Placed {
		node: AtlasNode;
		parent?: Placed;
		angle: number;
		radius: number;
		x: number;
		y: number;
		size: number;
		mastery: number[];
		total: number;
		games?: Tally;
	}

	let { atlas, selected, onselect }: { atlas: AtlasNode[]; selected?: string; onselect: (id: string) => void } = $props();

	const WIDTH = 920;
	const HEIGHT = 600;
	const REACH = 250;
	const leaves = (n: AtlasNode): number => (n.children.length ? n.children.reduce((sum, c) => sum + leaves(c), 0) : 1);
	const depthOf = (n: AtlasNode): number => 1 + Math.max(0, ...n.children.map(depthOf));

	const placed = $derived.by(() => {
		const total = atlas.reduce((sum, n) => sum + leaves(n), 0);
		const ring = REACH / Math.max(1, ...atlas.map(depthOf));
		const most = Math.max(1, ...flat(atlas).map((n) => n.opening?.moves ?? 0));
		const out: Placed[] = [];
		let next = 0;
		const place = (node: AtlasNode, depth: number, parent?: Placed): Placed => {
			const sides = node.opening?.sides ?? [];
			const played = sides.flatMap((s) => (s.played ? [s.played] : []));
			const p: Placed = {
				node, parent, angle: 0, radius: node.children.length ? (depth - 0.5) * ring : REACH, x: 0, y: 0,
				size: node.opening ? 7 + 11 * Math.sqrt(node.opening.moves / most) : 3.5,
				mastery: [0, 1, 2, 3, 4, 5].map((rung) => sides.reduce((sum, s) => sum + s.mastery[rung], 0)),
				total: sides.reduce((sum, s) => sum + s.total, 0),
				games: played.length ? played.reduce((a, b) => ({ games: a.games + b.games, wins: a.wins + b.wins, draws: a.draws + b.draws })) : undefined,
			};
			out.push(p);
			const kids = node.children.map((c) => place(c, depth + 1, p));
			p.angle = kids.length ? (kids[0].angle + kids.at(-1)!.angle) / 2 : ((next++ + 0.5) / total) * 2 * Math.PI;
			p.x = WIDTH / 2 + p.radius * Math.sin(p.angle);
			p.y = HEIGHT / 2 - p.radius * Math.cos(p.angle);
			return p;
		};
		for (const root of atlas) place(root, 1);
		return out;
	});

	function flat(nodes: AtlasNode[]): AtlasNode[] {
		return nodes.flatMap((n) => [n, ...flat(n.children)]);
	}

	function link(p: Placed) {
		if (!p.parent) return `M${WIDTH / 2} ${HEIGHT / 2}L${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
		const mid = (p.parent.radius + p.radius) / 2;
		const at = (angle: number) => `${(WIDTH / 2 + mid * Math.sin(angle)).toFixed(1)} ${(HEIGHT / 2 - mid * Math.cos(angle)).toFixed(1)}`;
		return `M${p.parent.x.toFixed(1)} ${p.parent.y.toFixed(1)}C${at(p.parent.angle)} ${at(p.angle)} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
	}

	const before = (p: Placed, rung: number) => (100 * p.mastery.slice(1, rung).reduce((sum, n) => sum + n, 0)) / Math.max(1, p.total);
	const right = (p: Placed) => Math.sin(p.angle) >= 0;
	const level = (p: Placed): number => (p.parent ? 1 + level(p.parent) : 1);
</script>

<div class="map">
	<svg viewBox="0 0 {WIDTH} {HEIGHT}" role="img" aria-label="Map of the openings">
		{#each placed as p (p.node.label + (p.parent?.node.label ?? ''))}
			<path class="link" class:dim={p.node.opening && !p.node.opening.built} d={link(p)} style:stroke-width={Math.max(1.4, 4.6 - level(p) * 0.5)} />
			<path class="glow" d={link(p)} />
		{/each}
		<circle class="start" cx={WIDTH / 2} cy={HEIGHT / 2} r="5" />
		{#each placed as p (p.node.label + (p.parent?.node.label ?? ''))}
			{@const o = p.node.opening}
			{@const tx = p.x + (right(p) ? 1 : -1) * (p.size + 6)}
			{#if o}
				<a href="?opening={o.id}" class:dim={!o.built} class:on={o.id === selected} aria-current={o.id === selected} onclick={(e) => { e.preventDefault(); onselect(o.id); }}>
					{#if o.id === selected}<circle class="halo" cx={p.x} cy={p.y} r={p.size + 6} />{/if}
					<circle class="medal" cx={p.x} cy={p.y} r={p.size} />
					{#if p.games}<circle cx={p.x} cy={p.y} r={p.size} fill={heat(p.games)} />{/if}
					<circle class="ring" cx={p.x} cy={p.y} r={p.size} pathLength="100" />
					{#each [1, 2, 3, 4, 5] as rung (rung)}
						{#if p.mastery[rung]}
							<circle class="ring" cx={p.x} cy={p.y} r={p.size} pathLength="100" style:stroke="var(--m{rung})"
								stroke-dasharray="{(100 * p.mastery[rung]) / p.total} 100" stroke-dashoffset={-before(p, rung)} transform="rotate(-90 {p.x} {p.y})" />
						{/if}
					{/each}
					{#if p.node.children.length}
						<text x={p.x} y={p.y - p.size - 9} class="name" text-anchor="middle">{o.name}</text>
					{:else}
						<text x={tx} y={p.y} class="name" text-anchor={right(p) ? 'start' : 'end'}>{o.name}</text>
					{/if}
				</a>
			{:else}
				<circle class="fork" cx={p.x} cy={p.y} r={p.size} />
				<text x={tx} y={p.y - 7} class="moves" text-anchor={right(p) ? 'start' : 'end'}>{p.node.label}</text>
			{/if}
		{/each}
	</svg>
</div>

<style>
	.map {
		max-width: 920px;
		margin: 0 auto;
		border-radius: 10px;
		overflow: hidden;
		background: #071012;
	}
	svg {
		width: 100%;
		display: block;
		background: url(/theme/roots.webp) center / cover no-repeat;
	}
	.link {
		fill: none;
		stroke: #5b432b;
		stroke-linecap: round;
	}
	.glow {
		fill: none;
		stroke: rgb(124 195 95 / 0.55);
		stroke-width: 1;
		stroke-dasharray: 2 7;
	}
	.start {
		fill: #2a2016;
		stroke: var(--m5);
		stroke-width: 2;
	}
	.fork {
		fill: #2a2016;
		stroke: var(--drift);
		stroke-width: 1.2;
	}
	.medal {
		fill: #24302e;
		stroke: rgb(236 228 208 / 0.2);
	}
	a:hover .medal,
	a:focus .medal,
	.on .medal {
		stroke: var(--ink);
	}
	.halo {
		fill: none;
		stroke: var(--ink);
		stroke-width: 1.5;
		stroke-dasharray: 3 4;
	}
	.ring {
		fill: none;
		stroke: rgb(236 228 208 / 0.16);
		stroke-width: 4;
	}
	a {
		cursor: pointer;
	}
	.dim {
		opacity: 0.45;
	}
	text {
		dominant-baseline: middle;
		fill: var(--ink);
		paint-order: stroke;
		stroke: #071012;
		stroke-width: 3.5px;
	}
	.name {
		font: 700 11.5px var(--label);
		letter-spacing: 0.02em;
	}
	a:hover .name,
	a:focus .name {
		font-weight: 700;
	}
	.moves {
		font-size: 9px;
		fill: var(--muted);
	}
</style>
