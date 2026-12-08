<script lang="ts">
	import { balance, describeSquare, powerMap } from '../power.ts';
	import { findTactics } from '../tactics.ts';
	import type { BoardPosition, Shape } from '../types.ts';
	import { squareAt } from './cells.ts';
	import Chessboard from './Chessboard.svelte';
	import PowerLayer from './PowerLayer.svelte';
	import TacticsLayer from './TacticsLayer.svelte';

	interface Props {
		position: BoardPosition;
		lastMove?: string;
		orientation?: 'white' | 'black';
		interactive?: boolean;
		onmove?: (uci: string) => void;
		arrows?: { uci: string; brush: 'red' | 'green' }[];
		shapes?: Shape[];
		overlays?: { power: boolean; tactics?: boolean };
		/** The side the overlays count as yours; defaults to the side at the bottom. */
		you?: 'white' | 'black';
	}
	let { position, lastMove, orientation = 'white', interactive = true, onmove, arrows = [], shapes = [], overlays, you }: Props = $props();

	let wrap: HTMLElement;
	let hovered = $state<number>();

	const side = $derived(you ?? orientation);
	const hues = $derived(side === 'white' ? '--you: var(--white-side); --them: var(--black-side)' : '--you: var(--black-side); --them: var(--white-side)');
	const map = $derived(overlays?.power ? powerMap(position.fen) : undefined);
	const found = $derived(overlays?.tactics ? findTactics(position.fen) : undefined);
	const all = $derived(found ? [...found.pins, ...found.forks] : []);

	let pointed = $state<string[]>([]);
	let picked = $state<{ fen: string; ids: string[] }>();
	const chosen = $derived(picked?.fen === position.fen ? picked.ids : []);
	const focus = $derived(pointed.length ? pointed : chosen);
	const shown = $derived(all.filter((t) => focus.includes(t.id)));

	function pick(ids: string[]) {
		picked = chosen.join() === ids.join() ? undefined : { fen: position.fen, ids };
	}

	const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
	const summary = $derived(
		!found || !all.length ? 'No pins or forks.' : `${plural(found.pins.length, 'pin')} and ${plural(found.forks.length, 'fork')}. Hover over or tap an icon to see one.`
	);

	const heat = $derived(new Map(map ? balance(map, side).flatMap((n, sq) => (n ? [[sq, `${n > 0 ? 'you' : 'them'}${Math.min(3, Math.abs(n))}`] as const] : [])) : []));
	const drawn = $derived([...arrows.map((a) => ({ orig: a.uci.slice(0, 2), dest: a.uci.slice(2, 4), brush: a.brush })), ...shapes]);

	function point(e: PointerEvent) {
		if (map) hovered = squareAt(e, wrap, orientation);
	}

	function leave(e: PointerEvent) {
		if (e.pointerType !== 'touch') hovered = undefined;
	}
</script>

<div class="board" style={hues} bind:this={wrap} role="presentation" onpointermove={point} onpointerdown={point} onpointerleave={leave}>
	<Chessboard {position} {lastMove} {orientation} {interactive} {onmove} shapes={drawn} marks={heat} />
	{#if map}<PowerLayer {map} {orientation} you={side} hovered={shown.length ? undefined : hovered} />{/if}
	{#if found}<TacticsLayer {found} {orientation} {focus} onpoint={(ids) => (pointed = ids)} onpick={pick} />{/if}
</div>
{#if map || found}
	<p class="readout" style={hues}>
		{#if shown.length}
			{shown.map((t) => t.text).join(' ')}
		{:else if map && hovered !== undefined}
			{describeSquare(map, hovered)}
		{:else}
			{#if map}<span><span class="key you"></span> yours <span class="key them"></span> your opponent's · <b>2v1</b> attackers v defenders, <b class="won">red</b> if it can be won</span>{/if}
			{#if found}<span>{summary}</span>{/if}
		{/if}
	</p>
	{#if all.length}
		<ul class="tactic-list">
			{#each all as t (t.id)}
				<li><button aria-pressed={chosen.includes(t.id)} onclick={() => pick([t.id])}>{t.text}</button></li>
			{/each}
		</ul>
	{/if}
{/if}

<style>
	.board {
		flex: 1;
		aspect-ratio: 1;
		position: relative;
		container-type: inline-size;
		--won: #c9563a;
		border-radius: 3px;
		box-shadow: 0 0 0 5px #2a2016, 0 0 0 7px var(--drift), 0 16px 40px rgb(0 0 0 / 0.6);
	}
	.board :global(.square.you1) {
		box-shadow: inset 0 0 0 100vmax color-mix(in srgb, var(--you) 20%, transparent);
	}
	.board :global(.square.you2) {
		box-shadow: inset 0 0 0 100vmax color-mix(in srgb, var(--you) 34%, transparent);
	}
	.board :global(.square.you3) {
		box-shadow: inset 0 0 0 100vmax color-mix(in srgb, var(--you) 48%, transparent);
	}
	.board :global(.square.them1) {
		box-shadow: inset 0 0 0 100vmax color-mix(in srgb, var(--them) 24%, transparent);
	}
	.board :global(.square.them2) {
		box-shadow: inset 0 0 0 100vmax color-mix(in srgb, var(--them) 40%, transparent);
	}
	.board :global(.square.them3) {
		box-shadow: inset 0 0 0 100vmax color-mix(in srgb, var(--them) 56%, transparent);
	}
	.readout {
		flex-basis: 100%;
		margin: 0;
		min-height: 3em;
		font-size: 14px;
		color: var(--muted);
	}
	.readout > span {
		display: block;
	}
	.tactic-list {
		flex-basis: 100%;
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: 6px;
	}
	.tactic-list button {
		width: 100%;
		text-align: left;
		font-size: 14px;
	}
	@media (hover: hover) {
		.tactic-list {
			display: none;
		}
	}
	.key {
		display: inline-block;
		width: 0.9em;
		height: 0.9em;
		border-radius: 2px;
		vertical-align: -0.1em;
		background: color-mix(in srgb, var(--you) 75%, transparent);
	}
	.key.them {
		margin-left: 6px;
		background: color-mix(in srgb, var(--them) 80%, transparent);
	}
	.won {
		color: var(--blunder);
	}
</style>
