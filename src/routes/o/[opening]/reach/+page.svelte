<script lang="ts">
	import { onDestroy, untrack } from 'svelte';
	import Board from '#lib/components/Board.svelte';
	import { type ReachNote, epdOf, reachNote } from '#lib/drill.ts';
	import { findMove, lineText, nameOf, post, stepsTo } from '#lib/line.ts';
	import { type PlayedMove, playUci } from '#lib/play-on.ts';

	interface Played extends PlayedMove {
		ply: number;
		from: string;
		note?: ReachNote;
	}

	let { data } = $props();
	const { tree, at, starts } = untrack(() => data);
	const id = tree.opening.id;
	const steps = stepsTo(tree, at);
	const name = nameOf(tree, steps);
	const target = tree.positions[at];
	const line = new Set(steps.map((s) => s.move.to));
	const Side = (c: 'white' | 'black') => (c === 'white' ? 'White' : 'Black');

	let played = $state<Played[]>([]);
	let takebacks = $state(0);
	let started = $state<number>();
	let ended = $state<number>();
	let now = $state(Date.now());
	let gaveUp = $state(false);
	let best = $state<number | null>(untrack(() => data.best));
	let newBest = $state(false);

	const timer = setInterval(() => (now = Date.now()), 250);
	onDestroy(() => clearInterval(timer));

	const here = $derived(played.at(-1)?.position ?? tree.positions[tree.root]);
	const reached = $derived(epdOf(here.fen) === at);
	const over = $derived(reached || gaveUp);
	const notes = $derived(played.filter((p) => p.note));
	const flags = $derived(played.filter((p) => p.note?.flag).length);
	const elapsed = $derived(started === undefined ? 0 : (ended ?? now) - started);
	const clock = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;

	function onmove(uci: string) {
		if (over) return;
		const move = playUci(here.fen, uci);
		if (!move) return;
		started ??= Date.now();
		const from = epdOf(here.fen);
		const ply = played.length + 1;
		const to = epdOf(move.position.fen);
		played.push({ ...move, ply, from, note: reachNote(tree, starts, line, from, move.uci, move.san, ply, to) });
		if (to === at) finish();
	}

	function finish() {
		ended = Date.now();
		const ms = ended - (started ?? ended);
		newBest = best !== null && ms < best;
		best = best === null ? ms : Math.min(best, ms);
		const credit = played.flatMap((p) => {
			const move = tree.positions[p.from] && findMove(tree, p.from, p.uci);
			return move && move.card ? [{ from: p.from, uci: move.uci }] : [];
		});
		post('/api/drill', { action: 'reach', opening: id, line: at, reached: { ms, takebacks, flags, credit } });
	}

	function takeBack() {
		if (!played.length || over) return;
		played.pop();
		takebacks++;
	}

	function again() {
		played = [];
		takebacks = 0;
		started = undefined;
		ended = undefined;
		gaveUp = false;
		newBest = false;
	}

	function giveUp() {
		gaveUp = true;
		ended = Date.now();
	}
</script>

<div class="split">
	<section>
		<div class="boardwrap">
			<Board position={here} lastMove={played.at(-1)?.uci} orientation={tree.side} interactive={!over} {onmove} you={tree.side} />
		</div>
		<p class="muted turnline">{reached ? 'This is the position.' : gaveUp ? 'Stopped.' : `${Side(here.turn)} to move. You play both sides.`}</p>
		<div class="bar">
			<button onclick={takeBack} disabled={!played.length || over}>← Take back</button>
			{#if over}<button class="primary" onclick={again}>Try again</button>{:else}<button onclick={giveUp} disabled={!played.length}>Give up</button>{/if}
		</div>
	</section>

	<section>
		<div class="card">
			<div class="head">
				<h1><span class="tag main">Reach this position</span> {name}</h1>
				<a href="/o/{id}?at={encodeURIComponent(at)}">{over ? 'Back to the line' : 'Stop'}</a>
			</div>
			<div class="target">
				<div class="mini"><Board position={target} orientation={tree.side} interactive={false} /></div>
				<div class="stats">
					<p class="muted">Get here from the starting position, playing White and Black, with no hints. Any move order that gets here counts.</p>
					<p><b>{played.length} / {target.path.length}</b> half-moves</p>
					<p><b>{clock(elapsed)}</b> on the clock{#if best !== null}, best {clock(best)}{/if}</p>
				</div>
			</div>
		</div>

		{#if reached}
			<div class="card done">
				<h2>Reached {#if newBest}<span class="tag main">New best</span>{/if}</h2>
				<p>{clock(elapsed)}, {played.length} half-moves, {takebacks === 1 ? 'one take-back' : takebacks ? `${takebacks} take-backs` : 'no take-backs'}{flags ? `, ${flags === 1 ? 'one move-order note' : `${flags} move-order notes`}` : ''}.</p>
				<p>Every course move you played as {Side(tree.side)} counts as a review{takebacks ? ', marked as hard because of the take-backs' : ''}.</p>
				<div class="bar">
					<button class="primary" onclick={again}>Try again</button>
					<a class="button" href="/o/{id}/drill?at={encodeURIComponent(at)}">Drill this variation</a>
				</div>
			</div>
		{:else if gaveUp}
			<div class="card">
				<h2>The course gets there like this</h2>
				<p>{lineText(steps)}</p>
				<div class="bar"><button class="primary" onclick={again}>Try again</button></div>
			</div>
		{/if}

		<div class="card">
			<h2>Your moves</h2>
			{#if played.length}
				<p class="moves">
					{#each played as p (p.ply)}<span class:flagged={p.note?.flag}>{p.ply % 2 ? `${(p.ply + 1) / 2}. ` : ''}{p.san}</span>{' '}{/each}
				</p>
			{:else}
				<p class="muted">Play the first move on the board. The clock starts when you do.</p>
			{/if}
			{#each notes as p (p.ply)}<p class="note" class:flag={p.note?.flag}>{p.note?.text}</p>{/each}
		</div>
	</section>
</div>

<style>
	.head {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
		gap: 12px;
		flex-wrap: wrap;
		margin-bottom: 10px;
	}
	.head h1 {
		font-size: 18px;
		display: flex;
		gap: 8px;
		align-items: center;
		flex-wrap: wrap;
	}
	.turnline {
		margin: 8px 0 0;
		font-size: 14px;
	}
	.target {
		display: flex;
		gap: 16px;
		align-items: flex-start;
		flex-wrap: wrap;
	}
	.mini {
		width: 180px;
		display: flex;
		flex: none;
	}
	.stats {
		flex: 1;
		min-width: 200px;
	}
	.stats p {
		margin: 0 0 6px;
	}
	.stats b {
		font-size: 20px;
	}
	.moves {
		line-height: 1.8;
	}
	.flagged {
		color: var(--mistake);
		font-weight: 700;
		border-bottom: 2px dotted var(--mistake);
	}
	.note {
		font-size: 14px;
		border-radius: 6px;
		padding: 8px 12px;
		background: var(--bg);
		border: 1px solid var(--line);
	}
	.note.flag {
		border-color: var(--mistake);
	}
	.card.done {
		border-left: 4px solid var(--main);
	}
</style>
