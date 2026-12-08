<script lang="ts">
	import { heat, score, tallyText } from '#lib/heat.ts';
	import { movesText } from '#lib/levels.ts';
	import type { PlayedNode } from '#lib/types.ts';

	type View = 'white' | 'black' | 'all';
	export interface Selection { view: View; path: string[]; node: PlayedNode; course?: { id: string; name: string } }

	let { trees, selected = $bindable() }: { trees: Record<'white' | 'black', PlayedNode[]>; selected?: Selection } = $props();
	const ROWS = 4;
	let split = $state(true);
	let hover = $state('');

	function merge(a: PlayedNode[], b: PlayedNode[]): PlayedNode[] {
		const by = new Map<string, PlayedNode>();
		for (const n of [...a, ...b]) {
			const m = by.get(n.san);
			by.set(n.san, m ? { ...m, games: m.games + n.games, wins: m.wins + n.wins, draws: m.draws + n.draws, ids: [...m.ids, ...n.ids], children: merge(m.children, n.children) } : n);
		}
		return [...by.values()].sort((x, y) => y.games - x.games);
	}

	const roots = $derived<Record<View, PlayedNode[]>>({ ...trees, all: merge(trees.white, trees.black) });
	const views = $derived<View[]>(split ? ['white', 'black'] : ['all']);
	const TITLE = { white: 'As White', black: 'As Black', all: 'All games' };

	function walk(view: View, path: string[]) {
		let level = roots[view];
		let node: PlayedNode | undefined;
		let course: Selection['course'];
		for (const san of path) {
			node = level.find((n) => n.san === san);
			if (!node) return;
			course = node.course ?? course;
			level = node.children;
		}
		return node && { node, course };
	}

	const focus = (view: View) => (selected?.view === view ? selected.path : []);
	const total = (nodes: PlayedNode[]) => nodes.reduce((t, n) => ({ games: t.games + n.games, wins: t.wins + n.wins, draws: t.draws + n.draws }), { games: 0, wins: 0, draws: 0 });

	function select(view: View, path: string[]) {
		const hit = walk(view, path);
		selected = hit ? { view, path, ...hit } : undefined;
	}

	/** Whether the same line goes very differently for the player on the other side. */
	function lopsided(view: View, path: string[], node: PlayedNode) {
		if (view === 'all' || node.games < 3) return false;
		const other = walk(view === 'white' ? 'black' : 'white', path)?.node;
		return !!other && other.games >= 3 && Math.abs(score(other) - score(node)) >= 0.4;
	}

	function rowLabel(view: View, ply: number) {
		const white = ply % 2 === 1;
		if (view === 'all') return white ? 'White' : 'Black';
		return white === (view === 'white') ? 'You play' : 'They play';
	}

	function setSplit(value: boolean) {
		split = value;
		selected = undefined;
	}
</script>

{#snippet block(view: View, node: PlayedNode, path: string[], rows: number)}
	{@const key = path.join(' ')}
	{@const uneven = lopsided(view, path, node)}
	<div class="node" style:flex-grow={node.games}>
		<button class="cell" class:course={node.course} class:twin={hover === key} style:background={heat(node)}
			title="{movesText(path)}{node.name ? ` · ${node.name}` : ''} · {tallyText(node)}{uneven ? ' · goes very differently on the other side' : ''}"
			onmouseenter={() => (hover = key)} onmouseleave={() => (hover = '')} onclick={() => select(view, path)}>
			{node.san}{#if node.games > 1}<small>{node.wins}/{node.games}</small>{/if}{#if uneven}<b>≠</b>{/if}
		</button>
		{#if rows > 1 && node.children.length}
			<div class="kids">{#each node.children as child (child.san)}{@render block(view, child, [...path, child.san], rows - 1)}{/each}</div>
		{/if}
	</div>
{/snippet}

<div class="bar switch">
	<button aria-pressed={split} onclick={() => setSplit(true)}>Split by colour</button>
	<button aria-pressed={!split} onclick={() => setSplit(false)}>All games together</button>
</div>

{#each views as view (view)}
	{@const path = focus(view)}
	{@const top = path.length ? (walk(view, path)?.node.children ?? []) : roots[view]}
	{@const sum = total(roots[view])}
	<h3>{TITLE[view]} <span class="muted">{tallyText(sum)}</span></h3>
	{#if path.length}
		<p class="crumbs">
			<button class="crumb" onclick={() => (selected = undefined)}>All</button>
			{#each path as san, i (i)}<span>›</span><button class="crumb" onclick={() => select(view, path.slice(0, i + 1))}>{movesText([san], i)}</button>{/each}
		</p>
	{/if}
	{#if top.length}
		<div class="icicle">
			<div class="labels">{#each { length: ROWS } as _, i (i)}<span>{rowLabel(view, path.length + i + 1)}</span>{/each}</div>
			<div class="kids">{#each top as node (node.san)}{@render block(view, node, [...path, node.san], ROWS)}{/each}</div>
		</div>
	{:else}
		<p class="muted">{path.length ? 'No recorded moves beyond this point.' : 'No finished games yet.'}</p>
	{/if}
{/each}

<div class="legend">
	<span>Width is how many games reached the move</span>
	<span><i class="dot" style:background="var(--main)"></i>you win</span>
	<span><i class="dot" style:background="var(--blunder)"></i>you lose</span>
	<span>Colour is faint under five games</span>
	<span><i class="key"></i>a course starts here</span>
	<span><b>≠</b> goes very differently on the other side</span>
</div>

<style>
	.switch {
		margin: 0 0 4px;
	}
	h3 {
		font-size: 14px;
		margin: 14px 0 6px;
	}
	h3 span {
		font-weight: 400;
	}
	.crumbs {
		display: flex;
		gap: 6px;
		align-items: center;
		font-size: 13px;
		margin: 0 0 6px;
	}
	.crumb {
		border: none;
		padding: 0;
		background: none;
		text-decoration: underline;
	}
	.icicle {
		display: grid;
		grid-template-columns: 76px minmax(0, 1fr);
		gap: 8px;
	}
	.labels {
		display: flex;
		flex-direction: column;
		gap: 2px;
		font-size: 12px;
		color: var(--muted);
	}
	.labels span {
		height: 30px;
		display: flex;
		align-items: center;
	}
	.kids {
		display: flex;
		gap: 2px;
	}
	.node {
		flex-basis: 0;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}
	.cell {
		height: 30px;
		border: none;
		border-radius: 4px;
		padding: 0 2px;
		font-size: 13px;
		display: flex;
		gap: 5px;
		align-items: center;
		justify-content: center;
		white-space: nowrap;
		overflow: hidden;
	}
	.cell small {
		opacity: 0.75;
	}
	.cell.course, .key {
		outline: 1.5px dashed var(--ink);
		outline-offset: -3px;
	}
	.cell.twin, .cell:hover {
		box-shadow: inset 0 0 0 2px var(--ink);
	}
	.key {
		width: 16px;
		height: 12px;
		border-radius: 3px;
		display: inline-block;
	}
</style>
