<script lang="ts" module>
	export interface MapState {
		found: boolean;
		ready: number;
		next: boolean;
		bloom: boolean;
		/** The first of its guardians awake, if any are. */
		guardian?: { name: string; portrait: string };
		wilting: number;
	}
</script>

<script lang="ts">
	import type { AtlasNode } from '#lib/server/atlas.ts';

	interface Placed {
		node: AtlasNode;
		parent?: Placed;
		angle: number;
		radius: number;
		x: number;
		y: number;
		size: number;
		grown: boolean;
	}

	let { atlas, states, selected, onselect }: { atlas: AtlasNode[]; states: Record<string, MapState>; selected?: string; onselect: (id: string) => void } = $props();

	const WIDTH = 920;
	const HEIGHT = 600;
	const REACH = 250;
	const leaves = (n: AtlasNode): number => (n.children.length ? n.children.reduce((sum, c) => sum + leaves(c), 0) : 1);
	const depthOf = (n: AtlasNode): number => 1 + Math.max(0, ...n.children.map(depthOf));
	const grownBelow = (n: AtlasNode): boolean => (n.opening ? !!states[n.opening.id]?.found : false) || n.children.some(grownBelow);

	const placed = $derived.by(() => {
		const total = atlas.reduce((sum, n) => sum + leaves(n), 0);
		const ring = REACH / Math.max(1, ...atlas.map(depthOf));
		const most = Math.max(1, ...flat(atlas).map((n) => n.opening?.moves ?? 0));
		const out: Placed[] = [];
		let next = 0;
		const place = (node: AtlasNode, depth: number, parent?: Placed): Placed => {
			const p: Placed = {
				node, parent, angle: 0, radius: node.children.length ? (depth - 0.5) * ring : REACH, x: 0, y: 0,
				size: node.opening ? 7 + 11 * Math.sqrt(node.opening.moves / most) : 3.5, grown: grownBelow(node),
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

	const right = (p: Placed) => Math.sin(p.angle) >= 0;
	const level = (p: Placed): number => (p.parent ? 1 + level(p.parent) : 1);
</script>

<div class="map">
	<svg viewBox="0 0 {WIDTH} {HEIGHT}" role="img" aria-label="Campaign map of the openings">
		<defs><clipPath id="face"><circle r="10" /></clipPath></defs>
		{#each placed as p (p.node.label + (p.parent?.node.label ?? ''))}
			<path class="link" class:fog={!p.grown} d={link(p)} style:stroke-width={p.grown ? Math.max(1.6, 5.2 - level(p) * 0.6) : 1} />
		{/each}
		<circle class="start" cx={WIDTH / 2} cy={HEIGHT / 2} r="5" />
		{#each placed as p (p.node.label + (p.parent?.node.label ?? ''))}
			{@const o = p.node.opening}
			{@const tx = p.x + (right(p) ? 1 : -1) * (p.size + 6)}
			{#if o}
				{@const s = states[o.id]}
				<a href="?opening={o.id}" class:fog={!s?.found} class:on={o.id === selected} aria-current={o.id === selected} onclick={(e) => { e.preventDefault(); onselect(o.id); }}>
					<title>{s?.found ? `${o.name}: ${s.bloom ? 'in bloom' : 'found'}, ready for ${Math.round(100 * s.ready)}% of club games that reach it${s.wilting ? `, ${s.wilting} ${s.wilting === 1 ? 'line' : 'lines'} wilting` : ''}` : 'In the fog'}</title>
					{#if s?.next}<circle class="next" cx={p.x} cy={p.y} r={p.size + 5} />{/if}
					{#if o.id === selected}<circle class="halo" cx={p.x} cy={p.y} r={p.size + 6} />{/if}
					<circle class="medal" cx={p.x} cy={p.y} r={p.size} style:fill-opacity={s?.found ? 0.35 + 0.65 * s.ready : 1} />
					<circle class="ring" cx={p.x} cy={p.y} r={p.size} pathLength="100" />
					{#if s?.found && s.ready > 0}
						<circle class="ring ready" class:bloom={s.bloom} cx={p.x} cy={p.y} r={p.size} pathLength="100"
							stroke-dasharray="{100 * s.ready} 100" transform="rotate(-90 {p.x} {p.y})" />
					{/if}
					{#if p.node.children.length}
						<text x={p.x} y={p.y - p.size - 9} class="name" text-anchor="middle">{s?.found ? o.name : '?'}</text>
					{:else}
						<text x={tx} y={p.y} class="name" text-anchor={right(p) ? 'start' : 'end'}>{s?.found ? o.name : '?'}</text>
					{/if}
					{#if s?.found && s.wilting}
						<g class="wilting" transform="translate({p.x + (right(p) ? -1 : 1) * p.size * 0.8} {p.y + p.size * 0.8})">
							<title>{s.wilting} {s.wilting === 1 ? 'line' : 'lines'} wilting</title>
							<circle r="7.5" />
							<text text-anchor="middle">{s.wilting}</text>
						</g>
					{/if}
					{#if s?.found && s.guardian}
						<g class="guardian" transform="translate({p.x + (right(p) ? -1 : 1) * p.size * 0.8} {p.y - p.size * 0.8})">
							<title>{s.guardian.name} is awake</title>
							<circle r="11.5" />
							<image href={s.guardian.portrait} x="-10" y="-10" width="20" height="20" clip-path="url(#face)" />
						</g>
					{/if}
				</a>
			{:else}
				<circle class="fork" class:fog={!p.grown} cx={p.x} cy={p.y} r={p.size} />
				{#if p.grown}<text x={tx} y={p.y - 7} class="moves" text-anchor={right(p) ? 'start' : 'end'}>{p.node.label}</text>{/if}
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
		background: radial-gradient(rgb(7 16 18 / 0.2), rgb(7 16 18 / 0.55)), url(/theme/roots.webp) center / cover no-repeat;
	}
	.link {
		fill: none;
		stroke: #8a6236;
		stroke-linecap: round;
	}
	.link.fog {
		stroke: rgb(236 228 208 / 0.34);
		stroke-dasharray: 3 5;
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
	.fork.fog {
		fill: #071012;
		stroke: rgb(236 228 208 / 0.4);
	}
	.medal {
		fill: #24302e;
		stroke: rgb(236 228 208 / 0.2);
	}
	.fog .medal {
		fill: rgb(7 16 18 / 0.75);
		stroke: rgb(236 228 208 / 0.5);
		stroke-width: 1.2;
		stroke-dasharray: 2 3;
	}
	.fog .ring {
		display: none;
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
	.ring.ready {
		stroke: var(--m3);
	}
	.ring.bloom {
		stroke: var(--m5);
	}
	.next {
		fill: rgb(124 195 95 / 0.18);
		stroke: rgb(124 195 95 / 0.8);
		stroke-width: 1.5;
		animation: pulse 2.4s ease-in-out infinite;
		transform-box: fill-box;
		transform-origin: center;
	}
	@keyframes pulse {
		50% {
			opacity: 0.35;
			transform: scale(1.18);
		}
	}
	.wilting circle {
		fill: var(--wilt);
		stroke: #3d2f14;
		stroke-width: 1.5;
	}
	.wilting text {
		font: 700 9.5px var(--body);
		fill: #2a2016;
		stroke: none;
	}
	.guardian circle {
		fill: #071012;
		stroke: var(--m5);
		stroke-width: 2;
	}
	a {
		cursor: pointer;
	}
	text {
		dominant-baseline: middle;
		fill: var(--ink);
		paint-order: stroke;
		stroke: #071012;
		stroke-width: 3.5px;
	}
	.fog text {
		fill: rgb(236 228 208 / 0.55);
	}
	.name {
		font: 700 11.5px var(--label);
		letter-spacing: 0.02em;
	}
	.moves {
		font-size: 9px;
		fill: var(--muted);
	}
</style>
