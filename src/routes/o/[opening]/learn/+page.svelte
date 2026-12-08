<script lang="ts">
	import { isError } from '#lib/types.ts';
	import { goto, invalidateAll } from '$app/navigation';
	import Board from '#lib/components/Board.svelte';
	import CampaignHead from '#lib/components/CampaignHead.svelte';
	import CourseHead from '#lib/components/CourseHead.svelte';
	import EvalBar from '#lib/components/EvalBar.svelte';
	import Explanation from '#lib/components/Explanation.svelte';
	import OverlayToggles from '#lib/components/OverlayToggles.svelte';
	import { type Step, findMove, learnRatings, lineFrom, lineText, lineThrough, linesUpTo, numbered, playedByLearner, post } from '#lib/line.ts';
	import { narrator } from '#lib/narrator.svelte.ts';
	import { playUci } from '#lib/play.ts';
	import { studyOverlays as overlays } from '#lib/overlays.svelte.ts';
	import { Tour } from '#lib/tour.svelte.ts';
	import { onDestroy } from 'svelte';

	let { data } = $props();
	const tree = $derived(data.tree);
	const id = $derived(tree.opening.id);

	const picked = $derived(lineFrom(tree, data.line));
	const focused = $derived(!picked && data.at ? lineThrough(tree, data.at) : undefined);

	/** The line asked for, else the next line with something unseen, lowest level first. */
	const lesson = $derived.by(() => {
		if (picked) return { level: Math.max(...picked.map((s) => s.move.level)), steps: picked };
		if (focused) return focused;
		for (let level = 1; level <= tree.levels; level++) {
			const line = linesUpTo(tree, level).find((steps) => steps.some((s) => s.move.level === level && s.move.kind !== 'punish' && s.move.mastery === 0));
			if (line) return { level, steps: line };
		}
		return undefined;
	});
	const perLevel = $derived.by(() => {
		const out: { level: number; seen: number; total: number }[] = [];
		for (const m of Object.values(tree.moves).flat()) {
			if (m.kind === 'punish') continue;
			const row = (out[m.level - 1] ??= { level: m.level, seen: 0, total: 0 });
			row.total++;
			if (m.mastery > 0) row.seen++;
		}
		return out.filter(Boolean);
	});

	let phase = $state<'walk' | 'play' | 'done'>('walk');
	let index = $state(0);
	let missed = $state<Record<number, boolean>>({});
	let note = $state<{ text: string; good?: boolean }>();
	let checking = $state<ReturnType<typeof playUci>>();
	let started = $state('');
	const tour = new Tour(() => id, (i) => (index = i));
	onDestroy(() => tour.stop());

	// What the learner must play: the line up to their own blunder, where the right move replaces it.
	const playSteps = $derived.by(() => {
		if (!lesson) return [] as Step[];
		const mine = (s: Step) => tree.positions[s.from].turn === tree.side;
		const b = lesson.steps.findIndex((s) => isError(s.move.kind) && mine(s));
		if (b < 0) return lesson.steps;
		const right = mainMove(lesson.steps[b].from);
		return right ? [...lesson.steps.slice(0, b), { from: lesson.steps[b].from, move: right }] : lesson.steps.slice(0, b);
	});
	const firstNew = $derived(!lesson ? 0 : Math.max(0, lesson.steps.findIndex((s) => (focused ? s.from === data.at : s.move.mastery === 0 && s.move.kind !== 'punish'))));

	$effect(() => {
		const key = lesson ? lineText(lesson.steps) : '';
		if (key !== started) {
			started = key;
			tour.stop();
			phase = 'walk';
			index = firstNew;
			missed = {};
			note = undefined;
		}
	});

	const shown = $derived.by(() => {
		if (!lesson) return [];
		if (phase === 'walk') return lesson.steps.slice(0, index + 1);
		if (phase === 'play') return playSteps.slice(0, index);
		return lesson.steps;
	});
	const at = $derived(shown.length ? shown[shown.length - 1].move.to : tree.root);
	const position = $derived(tree.positions[at]);
	const current = $derived(shown.at(-1));
	const expected = $derived(phase === 'play' ? playSteps[index] : undefined);
	const myTurn = $derived(!!expected && playedByLearner(tree, expected));
	const blunder = $derived(lesson?.steps.find((s) => isError(s.move.kind)));
	const opponent = $derived(tree.side === 'white' ? 'Black' : 'White');
	const trap = $derived.by(() => {
		if (!lesson || !blunder) return undefined;
		return {
			mark: `${numbered(blunder.move)}${blunder.move.kind === 'blunder' ? '??' : '?'}`,
			mine: tree.positions[blunder.from].turn === tree.side,
			right: mainMove(blunder.from),
			reply: lesson.steps[lesson.steps.indexOf(blunder) + 1]?.move,
		};
	});

	function mainMove(from: string) {
		return tree.moves[from].find((m) => m.kind === 'main' || m.kind === 'trunk');
	}

	const canTour = $derived(!!data.speech && phase === 'walk' && !!lesson?.steps.slice(firstNew).some((s) => s.move.narrated));

	$effect(() => {
		if (canTour && narrator.on && lesson) void tour.prepare(lesson.steps.slice(firstNew));
	});

	function onkey(e: KeyboardEvent) {
		if (!tour.active) return;
		if (e.key === ' ') {
			e.preventDefault();
			tour.toggle();
		} else if (e.key === 'Escape') tour.stop();
	}

	function nextWalk() {
		if (!lesson) return;
		tour.stop();
		if (index < lesson.steps.length - 1) return void index++;
		post('/api/progress', { action: 'seen', keys: lesson.steps.map((s) => ({ opening: id, from: s.from, uci: s.move.uci })) });
		phase = 'play';
		// Lines past level 1 are replayed from the end of the opening's defining moves, not from move one.
		const from = lesson.level === 1 ? 0 : Math.min(firstNew, tree.positions[tree.start].path.length);
		index = Math.max(from, playSteps.findIndex((s, i) => i >= from && s.move.card));
		note = undefined;
	}

	$effect(() => {
		if (phase !== 'play') return;
		if (index >= playSteps.length) return void finishPlay();
		if (!playedByLearner(tree, playSteps[index])) {
			const timer = setTimeout(() => index++, 600);
			return () => clearTimeout(timer);
		}
	});

	function onmove(uci: string) {
		if (!expected || !myTurn || checking) return;
		const played = findMove(tree, expected.from, uci);
		if (played?.uci === expected.move.uci) {
			note = undefined;
			index++;
			return;
		}
		if (expected.move.kind === 'punish') return void punish(expected, index, uci);
		missed[index] = true;
		note = { text: isError(played?.kind) ? `${played.san} is the mistake this line warns about. Try again.`
			: played ? `${played.san} is in the course, but this line continues differently. Try again.`
			: 'Not that one. Try again, or ask for the answer.' };
	}

	/** A punishing move counts if it's about as strong as the course's, as in a drill. */
	async function punish(step: Step, at: number, uci: string) {
		const fen = tree.positions[step.from].fen;
		checking = playUci(fen, uci);
		note = undefined;
		try {
			const graded = await post<{ ok: boolean; san: string }>('/api/drill', { action: 'punish', fen, uci, expected: step.move.uci });
			if (index !== at) return;
			if (graded.ok) {
				note = { text: `${graded.san} works too. The course plays ${numbered(step.move)}, and the line goes on from there.`, good: true };
				index++;
			} else {
				missed[at] = true;
				note = { text: `${graded.san} lets ${opponent} off. Try again, or ask for the answer.` };
			}
		} catch (e) {
			note = { text: `Could not check that move: ${(e as Error).message}` };
		} finally {
			checking = undefined;
		}
	}

	async function finishPlay() {
		if (phase !== 'play') return;
		phase = 'done';
		for (const { step, rating } of learnRatings(tree, playSteps, missed)) {
			await post('/api/progress', { action: 'review', mode: 'learn', rating, key: { opening: id, from: step.from, uci: step.move.uci } });
		}
	}
</script>

<svelte:window onkeydown={onkey} />

<div class="split">
	<section>
		<div class="boardwrap">
			<EvalBar cp={current?.move.eval ?? 20} orientation={tree.side} />
			<Board position={tour.frame?.position ?? checking?.position ?? position} lastMove={tour.frame?.uci ?? checking?.uci ?? current?.move.uci} orientation={tree.side} interactive={phase === 'play' && myTurn && !checking} {onmove} shapes={tour.shapes} {overlays} />
		</div>
		<div class="bar"><OverlayToggles {overlays} /></div>
		{#if !data.campaign}
			<div class="card" style="margin-top:14px">
				<h2>Levels</h2>
				<table>
					<tbody>
						{#each perLevel as row (row.level)}
							<tr><td>Level {row.level}</td><td>{row.seen} / {row.total} seen</td>
								<td style="width:50%"><div class="mastery"><div class="m3" style:width="{(100 * row.seen) / row.total}%"></div></div></td></tr>
						{/each}
					</tbody>
				</table>
			</div>
		{/if}
	</section>

	<section>
		{#if data.campaign}
			<CampaignHead side={tree.side} place={data.campaign} title="Learn: {tree.opening.name}" />
		{:else}
			<CourseHead title="Learn: {tree.opening.name}" {id} side={tree.side} here="learn" />
		{/if}
		{#if !lesson}
			<div class="card"><p>You have seen every line in this opening. Keep it fresh with <a href="/review">Review</a>, or test it in <a href="/o/{id}/spar?side={tree.side}">Spar</a>.</p></div>
		{:else}
			<div class="line">Level {lesson.level} · {lineText(shown)}</div>
			{#if focused}<p class="muted">The line you left in Spar. <a href="/o/{id}/learn">Skip to the next new line</a></p>
			{:else if picked && !data.campaign}<p class="muted">A line from the <a href="/campaign">campaign</a>.</p>{/if}
			{#if trap && phase === 'walk'}
				<div class="card">
					{#if trap.mine}
						<h2>A mistake to avoid: <span class="mark">{trap.mark}</span></h2>
						<p>It looks natural, but it loses: {opponent} punishes it{trap.reply ? ` with ${numbered(trap.reply)}` : ''}.{trap.right ? ` When you play the line back, you play ${numbered(trap.right)} instead.` : ''}</p>
					{:else}
						<h2>Punish a mistake: <span class="mark">{trap.mark}</span></h2>
						<p>A tempting move for {opponent} that loses. This line shows how to punish it{trap.reply ? `, starting with ${numbered(trap.reply)}` : ''}, and then you play the punishment yourself.</p>
					{/if}
				</div>
			{/if}

			{#if phase === 'walk'}
				{#if tour.active}
					<div class="card">
						<h2>{current ? numbered(current.move) : ''} <span class="muted">move {index + 1} of {lesson.steps.length}</span></h2>
						{#if tour.loading}
							<p class="muted">Preparing the explanation…</p>
						{:else if tour.show}
							{#each tour.show.beats as b, i (i)}<p class:muted={i !== tour.beat}>{b.say}</p>{/each}
						{:else}
							<p class="muted">{current?.move.kind === 'punish' ? 'The punishment continues.' : 'No narration for this move.'}</p>
						{/if}
						<div class="bar">
							<button class="primary" onclick={() => tour.toggle()}>{tour.paused ? 'Resume' : 'Pause'}</button>
							<button onclick={() => tour.skip(lesson.steps)}>Skip this move</button>
							<button onclick={() => tour.stop()}>Stop</button>
							<span class="muted" style="font-size:13px">Space pauses, Esc stops.</span>
						</div>
					</div>
				{:else if current}
					<Explanation move={current.move} narrate={phase === 'walk'} punishText={blunder?.move.explanation?.punish} />
				{/if}
				{#if tour.error}<p class="bad">Could not narrate this line: {tour.error}</p>{/if}
				<div class="bar">
					{#if canTour && !tour.active}<button class="primary" onclick={() => tour.start(lesson.steps, firstNew)}>Walk me through it</button>{/if}
					<button onclick={() => { tour.stop(); index = Math.max(0, index - 1); }} disabled={index === 0}>← Back</button>
					<button class={canTour && !tour.active ? '' : 'primary'} onclick={nextWalk}>{index < lesson.steps.length - 1 ? 'Next move →' : 'Now play it yourself →'}</button>
					<span class="muted">Move {index + 1} of {lesson.steps.length}</span>
				</div>
			{:else if phase === 'play'}
				<div class="card">
					<h2>Your turn as {tree.side === 'white' ? 'White' : 'Black'}</h2>
					{#if expected && myTurn}
						<p>{expected.move.kind !== 'punish' ? 'Play the next move of this line on the board.' : expected.move.card ? 'Your opponent has just blundered. Punish it.' : 'Keep punishing it: play the next move.'}</p>
						{#if checking}<p class="muted">Checking your move…</p>{/if}
						<div class="bar"><button disabled={!!checking} onclick={() => { missed[index] = true; note = { text: `The move is ${numbered(expected.move)}.` }; }}>Show me</button></div>
					{:else}
						<p class="muted">Your opponent is moving…</p>
					{/if}
					{#if note}<p class={note.good ? 'good' : 'bad'}>{note.text}</p>{/if}
				</div>
			{:else}
				<div class="card">
					<h2>Line complete</h2>
					{#if note?.good}<p class="good">{note.text}</p>{/if}
					<p>The moves you played are now scheduled for review.</p>
					{#if data.campaign}
						<p>Now drill it. Get every question right first time and the line is grown.</p>
						<div class="bar"><a class="button primary" href="/o/{id}/drill?side={tree.side}&line={lesson.steps.map((s) => s.move.uci).join(',')}&campaign">Drill it now →</a></div>
					{:else}
						<div class="bar"><button class="primary" onclick={() => (focused || picked ? goto(`/o/${id}/learn`, { invalidateAll: true }) : invalidateAll())}>Next line →</button><a class="button" href="/o/{id}/drill?line={lesson.steps.map((s) => s.move.uci).join(',')}">Drill this line</a><a class="button" href="/o/{id}/spar?side={tree.side}">Spar this opening</a><a class="button" href="/">Stop here</a></div>
					{/if}
				</div>
			{/if}
		{/if}
	</section>
</div>

<style>
	.mark {
		font: 700 1.1rem var(--body);
	}
</style>
