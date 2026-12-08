<script lang="ts">
	import { untrack } from 'svelte';
	import AiNeeded from '#lib/components/AiNeeded.svelte';
	import Board from '#lib/components/Board.svelte';
	import CourseHead from '#lib/components/CourseHead.svelte';
	import EvalBar from '#lib/components/EvalBar.svelte';
	import Explanation from '#lib/components/Explanation.svelte';
	import OverlayToggles from '#lib/components/OverlayToggles.svelte';
	import TreeView from '#lib/components/TreeView.svelte';
	import { drillQuestions, drillSteps } from '#lib/drill.ts';
	import { movesText } from '#lib/levels.ts';
	import { type Step, endOf, findMove, lineText, numbered, post, stepsTo } from '#lib/line.ts';
	import { studyOverlays as overlays } from '#lib/overlays.svelte.ts';
	import { lineSans, playUci } from '#lib/play-on.ts';
	import { type BoardPosition, type TreeMove, isError } from '#lib/types.ts';
	import { nameOf, nextUnseen, variationName } from '#lib/variation.ts';

	interface PlayedOn { uci?: string; san?: string; position: BoardPosition; cp: number | null; line: string[] }

	let { data } = $props();
	const initial = untrack(() => data);
	let tree = $state(initial.tree);
	let steps = $state<Step[]>(stepsTo(initial.tree, initial.at && initial.tree.positions[initial.at] ? initial.at : initial.tree.start));
	let orientation = $state<'white' | 'black'>(initial.tree.side);
	let showEval = $state(true);
	let note = $state('');
	let question = $state('');
	let answer = $state('');
	let asking = $state(false);
	let offCourse = $state('');
	/** Moves played on past the course; the first entry is the course position play started from. */
	let played = $state<PlayedOn[] | null>(null);
	let engineDown = $state(false);
	let thinking = $state(0);

	const at = $derived(endOf(tree, steps));
	const position = $derived(tree.positions[at]);
	const last = $derived(steps.at(-1));
	const next = $derived(tree.moves[at] ?? []);
	const name = $derived(nameOf(tree, steps));
	const blunder = $derived([...steps].reverse().find((s) => isError(s.move.kind)));
	const upNext = $derived(next.length ? undefined : nextUnseen(tree, steps));
	const branchesHere = $derived(!!upNext && (upNext.from === tree.root || steps.some((s) => s.move.to === upNext.from)));
	const upNextName = $derived(upNext && variationName(nameOf(tree, stepsTo(tree, upNext.to))));
	const answerable = $derived(data.answerable && new Set(data.answerable));
	const drill = $derived(next.length ? [] : drillQuestions(tree, steps, (s) => !answerable || answerable.has(s.from + s.move.uci)));

	const here = $derived(played?.at(-1));
	const board = $derived(here?.position ?? position);
	const cp = $derived(played ? (played.findLast((p) => p.cp !== null)?.cp ?? 20) : (last?.move.eval ?? 20));
	const playedText = $derived(played ? movesText(played.slice(1).map((p) => p.san!), steps.length) : '');
	const engineSans = $derived(here ? lineSans(here.position.fen, here.line) : []);
	const engineText = $derived(played ? movesText(engineSans, steps.length + played.length - 1) : '');

	function go(move: TreeMove) {
		steps = [...stepsTo(tree, move.from), { from: move.from, move }];
		played = null;
		note = '';
		answer = '';
		if (move.mastery === 0 && move.kind !== 'punish') {
			move.mastery = 1;
			post('/api/progress', { action: 'seen', keys: [{ opening: tree.opening.id, from: move.from, uci: move.uci }] });
		}
	}

	function onmove(uci: string) {
		if (played) return playMove(uci);
		const move = findMove(tree, at, uci);
		if (move) go(move);
		else if (!next.length) playOn(uci);
		else {
			note = 'That move is not in the course from this position.';
			offCourse = uci;
		}
	}

	function back() {
		if (played) played = played.length > 2 ? played.slice(0, -1) : null;
		else steps = steps.slice(0, -1);
		note = '';
	}

	function restart() {
		steps = stepsTo(tree, tree.start);
		played = null;
		note = '';
	}

	function playOn(uci?: string) {
		note = '';
		engineDown = false;
		played = [{ position, cp: last?.move.eval ?? 20, line: last?.move.pv ?? [] }];
		if (!played[0].line.length) evaluate(played[0]);
		if (uci) playMove(uci);
	}

	function playMove(uci: string) {
		if (!played || !here) return;
		const move = playUci(here.position.fen, uci);
		if (!move) return;
		const onLine = here.line[0] === move.uci;
		played = [...played, { ...move, cp: onLine ? here.cp : null, line: onLine ? here.line.slice(1) : [] }];
		const now = played.at(-1)!;
		if (!now.line.length) evaluate(now);
	}

	async function evaluate(node: PlayedOn) {
		thinking++;
		try {
			const result = await post<{ cp: number; pv: string[] }>('/api/eval', { fen: node.position.fen });
			node.cp = result.cp;
			node.line = result.pv;
		} catch {
			engineDown = true;
		}
		thinking--;
	}

	async function ask() {
		if (!last || !question.trim()) return;
		asking = true;
		answer = '';
		try {
			answer = (await post<{ answer: string }>('/api/ask', { opening: tree.opening.id, from: last.from, uci: last.move.uci, question })).answer;
		} catch (error) {
			answer = `Could not get an answer: ${(error as Error).message}`;
		}
		asking = false;
	}

	async function switchSide() {
		const side = tree.side === 'white' ? 'black' : 'white';
		await post('/api/progress', { action: 'side', opening: tree.opening.id, side });
		location.reload();
	}
</script>

<div class="split">
	<section>
		<div class="boardwrap" class:off-course={!!played}>
			{#if showEval}<EvalBar {cp} {orientation} />{/if}
			<Board position={board} lastMove={here?.uci ?? last?.move.uci} {orientation} {onmove} {overlays} you={tree.side} />
		</div>
		<div class="bar">
			<button onclick={back} disabled={!steps.length && !played}>← Back</button>
			<button onclick={restart}>Start</button>
			<button onclick={() => (orientation = orientation === 'white' ? 'black' : 'white')}>Flip board</button>
			<button aria-pressed={showEval} onclick={() => (showEval = !showEval)}>Eval bar</button>
			<OverlayToggles {overlays} />
			<button onclick={switchSide}>Study as {tree.side === 'white' ? 'Black' : 'White'}</button>
		</div>
		<div class="card" style="margin-top:14px">
			<h2>Tree</h2>
			<TreeView {tree} current={steps.map((s) => s.move.to)} onselect={go} />
		</div>
	</section>

	<section>
		<CourseHead title={name} id={tree.opening.id} side={tree.side} here="study" />
		<div class="line">{lineText(steps) || 'Starting position'}{#if playedText}{' '}<span class="off-course">{playedText}</span>{/if}</div>
		{#if note}<p class="bad">{note} {#if offCourse}<button onclick={() => playOn(offCourse)}>Explore it anyway</button>{/if}</p>{/if}

		{#if played}
			<div class="card off-course">
				<h2>Playing on, outside the course</h2>
				<p>These moves are not part of the course and do not count toward your progress. Play any move, or follow the engine.</p>
				{#if engineText}<p><b>Engine’s line:</b> {engineText}</p>{:else if thinking}<p class="muted">The engine is thinking…</p>{/if}
				{#if engineDown}<p class="bad">The engine could not evaluate this position.</p>{/if}
				<div class="bar">
					<button class="primary" onclick={() => here && playMove(here.line[0])} disabled={!engineSans.length}>Engine’s move{engineSans.length ? `: ${engineSans[0]}` : ''}</button>
					<button onclick={() => (played = null)}>Back to the course</button>
				</div>
			</div>
		{/if}

		{#if tree.links[at]}
			<div class="card"><p>This position starts the <b>{tree.links[at].name}</b>, which has its own course. <a class="button" href="/o/{tree.links[at].id}">Open it</a></p></div>
		{/if}
		{#if last}
			<Explanation move={last.move} punishText={blunder?.move.explanation?.punish} />
		{/if}

		{#if !played}
			<div class="card" class:finished={!next.length}>
				{#if next.length}
					<h2>{position.turn === 'white' ? 'White' : 'Black'} to move <a class="button" style="margin-left:auto;font-weight:400;font-size:14px" href="/o/{tree.opening.id}/spar?side={tree.side}&at={encodeURIComponent(at)}">Spar from here</a></h2>
					<div class="moves">
						{#each next as move (move.uci)}
							<button onclick={() => go(move)}>
								<span class="dot m{move.mastery}"></span>
								<span class="tag {move.kind}">{move.kind === 'punish' ? 'punishment' : move.kind}</span>{move.san}
								{#if move.share !== null}<small>{Math.round(move.share * 100)}%</small>{/if}
							</button>
						{/each}
					</div>
				{:else}
					{@const variation = variationName(name)}
					<h2>{upNext ? 'Variation finished' : 'Course finished'}</h2>
					<p>That’s the end of the {#if variation}<b>{variation}</b>{:else}line in the <b>{tree.opening.name}</b>{/if}.</p>
					{#if !upNext}
						<p>You’ve seen every line of the {tree.opening.name} course. Test it in <a href="/o/{tree.opening.id}/spar?side={tree.side}">Spar</a>, or keep it fresh with <a href="/review">Review</a>.</p>
					{:else if branchesHere}
						<p>There’s a branch off this line you haven’t seen yet: <b>{numbered(upNext)}</b>.</p>
					{:else}
						<p>Your next unseen line starts with <b>{numbered(upNext)}</b>{#if upNextName}, in the {upNextName}{/if}.</p>
					{/if}
					<div class="bar">
						{#if upNext}<button class:primary={!drill.length} onclick={() => go(upNext)}>Go to {numbered(upNext)}</button>{/if}
						<button onclick={() => playOn()}>Play from here</button>
					</div>
					{#if drill.length}
						{@const last = data.drills[at]}
						{@const count = (kind: string) => drill.filter((q) => q.kind === kind).length}
						<hr />
						<h3>Drill this variation</h3>
						<p>{drill.length} questions on your {drillSteps(tree, steps).length} moves as {tree.side === 'white' ? 'White' : 'Black'} in this line.</p>
						<div class="chips">
							<span>Play the move <b>{count('recall')}</b></span>
							{#if count('why')}<span>Why? <b>{count('why')}</b></span>{/if}
							{#if count('skip')}<span>What if I skip it? <b>{count('skip')}</b></span>{/if}
						</div>
						{#if data.passes[at]}<p><b class="good">Passed</b> <span class="muted">on {new Date(data.passes[at]).toLocaleDateString()}, with every question right first time.</span></p>{/if}
						{#if last}<p class="muted">Last drilled {new Date(last.at).toLocaleDateString()}: {last.right} of {last.total} right first time.</p>{/if}
						<div class="bar">
							<a class="button primary" href="/o/{tree.opening.id}/drill?at={encodeURIComponent(at)}">Start drill</a>
							<a class="button" href="/o/{tree.opening.id}/reach?at={encodeURIComponent(at)}">Reach this position</a>
							{#if data.reaches[at]}<span class="muted">Best {Math.floor(data.reaches[at] / 60000)}:{String(Math.floor(data.reaches[at] / 1000) % 60).padStart(2, '0')}</span>{/if}
						</div>
					{/if}
				{/if}
			</div>
		{/if}

		{#if last}
			<div class="card">
				<h2>Ask why</h2>
				{#if data.ai}
					<textarea bind:value={question} placeholder="e.g. Why not Ng5 here? What is the plan for Black now?"></textarea>
					<div class="bar"><button onclick={ask} disabled={asking}>{asking ? 'Thinking…' : 'Ask'}</button></div>
					{#if answer}<p style="margin-top:10px">{answer}</p>{/if}
				{:else}
					<AiNeeded what="Asking about a position" />
				{/if}
			</div>
		{/if}
	</section>
</div>

<style>
	.boardwrap.off-course {
		outline: 3px dashed var(--variant);
		outline-offset: 4px;
		border-radius: 2px;
	}
	.card.off-course {
		border-left: 4px solid var(--variant);
	}
	.card.finished {
		border-left: 4px solid var(--main);
	}
	.card.finished hr {
		border: 0;
		border-top: 1px solid var(--line);
		margin: 14px 0;
	}
	.card.finished h3 {
		font-size: 15px;
		margin: 0 0 6px;
	}
	.chips {
		display: flex;
		gap: 8px;
		flex-wrap: wrap;
		margin-bottom: 9px;
	}
	.chips span {
		border: 1px solid var(--line);
		border-radius: 14px;
		padding: 2px 10px;
		font-size: 13px;
		background: var(--bg);
	}
	span.off-course {
		color: var(--variant);
		font-style: italic;
	}
</style>
