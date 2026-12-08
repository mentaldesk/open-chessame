<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import Board from '#lib/components/Board.svelte';
	import CampaignHead from '#lib/components/CampaignHead.svelte';
	import CampaignNext from '#lib/components/CampaignNext.svelte';
	import { type Grasp, type Question, drillQuestions, drillSteps, graspOf, questionText } from '#lib/drill.ts';
	import { type Step, findMove, lineText, nameOf, numbered, post, stepsAlong } from '#lib/line.ts';
	import { narrator } from '#lib/narrator.svelte.ts';
	import { playLine, playUci } from '#lib/play-on.ts';
	import { type BoardPosition, isError } from '#lib/types.ts';

	type Asked = Question & { retry?: boolean };
	type Choice = { text: string; right: boolean };
	type Answered =
		| { kind: 'recall'; correct: boolean }
		| { kind: 'why'; picked: number }
		| { kind: 'skip'; ok: boolean; san: string };

	let { data } = $props();
	const { tree, at, path } = untrack(() => data);
	const id = tree.opening.id;
	const steps = stepsAlong(tree, path);
	const mine = drillSteps(tree, steps);
	const name = nameOf(tree, steps);
	const opponent = tree.side === 'white' ? 'black' : 'white';
	const Side = (c: 'white' | 'black') => (c === 'white' ? 'White' : 'Black');
	const keyOf = (s: Step) => s.from + s.move.uci;
	const canAsk = (s: Step) => untrack(() => data.ai || keyOf(s) in data.why);

	let session = crypto.randomUUID();
	let sent: Promise<unknown>[] = [];
	let reported = false;
	let passed = $state<boolean | undefined>();
	let queue = $state.raw<Asked[]>(drillQuestions(tree, steps, canAsk));
	let index = $state(0);
	let answered = $state<Answered | undefined>();
	let note = $state('');
	let busy = $state(false);
	let error = $state('');
	let results = $state<Record<string, boolean>>({});
	let why = $state<Record<string, string[]>>(untrack(() => ({ ...data.why })));
	let showing = $state<number | undefined>();
	/** The punishing move tried, shown while it is checked and kept if it is good. */
	let pending = $state<{ position: BoardPosition; uci: string } | undefined>();

	const q = $derived(queue[index]);
	const finished = $derived(index >= queue.length);
	const missedOne = $derived(Object.values(results).some((right) => !right));
	const campaign = untrack(() => data.campaign);
	const learnLink = `/o/${id}/learn?side=${tree.side}&line=${path.join(',')}&campaign`;
	const asking = $derived(q ? questionText(tree, steps, q) : '');

	$effect(() => {
		if (!asking || !data.speech || !narrator.on) return;
		const [key, text] = [`drill:${session}:${index}:${asking}`, asking];
		const timer = setTimeout(() => narrator.say(key, `text=${encodeURIComponent(text)}`), 500);
		return () => {
			clearTimeout(timer);
			narrator.stop();
		};
	});
	const before = (s: Step) => steps[steps.indexOf(s) - 1]?.move.uci;

	const unaskable = new Set<string>();
	const askable = (question: Question) => question.kind !== 'why' || !unaskable.has(keyOf(question.step));

	function leaveOut(key: string) {
		unaskable.add(key);
		queue = queue.filter((question, i) => i < index || askable(question));
	}

	onMount(() => {
		if (!data.ai) return;
		for (const question of queue) {
			const key = keyOf(question.step);
			if (question.kind !== 'why' || key in why) continue;
			post<{ wrong: string[] | null }>('/api/drill', { action: 'why', opening: id, from: question.step.from, uci: question.step.move.uci })
				.then((r) => (r.wrong ? (why[key] = r.wrong) : leaveOut(key)))
				.catch(() => leaveOut(key));
		}
	});

	const shuffled = new Map<string, Choice[]>();
	function choicesFor(s: Step): Choice[] | undefined {
		const wrong = why[keyOf(s)];
		if (!wrong) return;
		if (!shuffled.has(keyOf(s))) {
			const all = [{ text: s.move.explanation!.quiz_answer, right: true }, ...wrong.map((text) => ({ text, right: false }))];
			for (let i = all.length - 1; i > 0; i--) {
				const j = Math.floor(Math.random() * (i + 1));
				[all[i], all[j]] = [all[j], all[i]];
			}
			shuffled.set(keyOf(s), all);
		}
		return shuffled.get(keyOf(s));
	}

	const line = $derived(q?.kind === 'skip' ? playLine(tree.positions[q.error.to].fen, q.error.pv.slice(0, 8)) : []);

	const view = $derived.by((): { position: BoardPosition; lastMove?: string; orientation: 'white' | 'black'; arrows: { uci: string; brush: 'green' | 'red' }[] } => {
		if (!q) return { position: tree.positions[at], lastMove: steps.at(-1)?.move.uci, orientation: tree.side, arrows: [] as { uci: string; brush: 'green' | 'red' }[] };
		if (q.kind === 'recall') {
			const right = answered?.kind === 'recall' && answered.correct;
			return {
				position: tree.positions[right ? q.step.move.to : q.step.from],
				lastMove: right ? q.step.move.uci : before(q.step),
				orientation: tree.side,
				arrows: answered?.kind === 'recall' && !answered.correct ? [{ uci: q.step.move.uci, brush: 'green' as const }] : []
			};
		}
		if (q.kind === 'why') return { position: tree.positions[q.step.move.to], lastMove: q.step.move.uci, orientation: tree.side, arrows: [] };
		if (showing !== undefined) return { position: line[showing].position, lastMove: line[showing].uci, orientation: opponent, arrows: [] };
		const tried = busy ? pending : answered?.kind === 'skip' && answered.ok ? pending : undefined;
		return {
			position: tried?.position ?? tree.positions[q.error.to],
			lastMove: tried?.uci ?? q.error.uci,
			orientation: opponent,
			arrows: answered?.kind === 'skip' && !answered.ok ? [{ uci: q.punish.uci, brush: 'green' as const }] : []
		};
	});

	function record(question: Asked, correct: boolean) {
		if (question.retry) return;
		results[`${question.kind}:${keyOf(question.step)}`] = correct;
		sent.push(post('/api/drill', { action: 'answer', answer: { session, opening: id, line: at, from: question.step.from, uci: question.step.move.uci, kind: question.kind, correct } }).catch(() => undefined));
	}

	$effect(() => {
		if (!finished || reported) return;
		reported = true;
		const finishing = { session, opening: id, line: at, side: tree.side, questions: queue.filter((question) => !question.retry).length };
		Promise.all(sent)
			.then(() => post<{ passed: boolean }>('/api/drill', { action: 'finish', finished: finishing }))
			.then((r) => {
				if (finishing.session !== session) return;
				passed = r.passed;
				if (passed && campaign) invalidateAll();
			})
			.catch(() => undefined);
	});

	function next() {
		answered = undefined;
		note = '';
		error = '';
		showing = undefined;
		pending = undefined;
		index++;
	}

	function onmove(uci: string) {
		if (!q || answered || busy) return;
		if (q.kind === 'recall') return recall(q, uci);
		if (q.kind === 'skip') return punish(q, uci);
	}

	function recall(question: Asked & { kind: 'recall' }, uci: string) {
		const played = findMove(tree, question.step.from, uci);
		if (played?.uci === question.step.move.uci) {
			answered = { kind: 'recall', correct: true };
			record(question, true);
			setTimeout(() => answered?.kind === 'recall' && queue[index] === question && next(), 900);
			return;
		}
		if (played && !isError(played.kind)) return void (note = `${played.san} is in the course too, but this line plays something else here. Try again.`);
		answered = { kind: 'recall', correct: false };
		note = played ? `${played.san} is a ${played.kind} the course warns about.` : '';
		record(question, false);
		if (!question.retry) queue = [...queue, { ...question, retry: true }];
	}

	async function punish(question: Asked & { kind: 'skip' }, uci: string) {
		const fen = tree.positions[question.error.to].fen;
		pending = playUci(fen, uci);
		busy = true;
		error = '';
		try {
			const graded = await post<{ ok: boolean; san: string }>('/api/drill', { action: 'punish', fen, uci, expected: question.punish.uci });
			answered = { kind: 'skip', ok: graded.ok, san: graded.san };
			record(question, graded.ok);
		} catch (e) {
			error = `Could not check that move: ${(e as Error).message}`;
		}
		busy = false;
	}

	function pick(i: number) {
		if (!q || q.kind !== 'why' || answered) return;
		answered = { kind: 'why', picked: i };
		record(q, !!choicesFor(q.step)?.[i].right);
	}

	function showLine() {
		showing = 0;
		const timer = setInterval(() => {
			if (showing === undefined || showing >= line.length - 1) return clearInterval(timer);
			showing++;
		}, 900);
	}

	function again() {
		session = crypto.randomUUID();
		sent = [];
		reported = false;
		passed = undefined;
		shuffled.clear();
		queue = drillQuestions(tree, steps, canAsk).filter(askable);
		results = {};
		index = -1;
		next();
	}

	const rows = $derived(
		mine.map((s) => {
			const answers = { recall: results[`recall:${keyOf(s)}`], why: results[`why:${keyOf(s)}`], skip: results[`skip:${keyOf(s)}`] };
			return { s, ...answers, grasp: graspOf(answers) };
		})
	);
	const score = $derived({ right: Object.values(results).filter(Boolean).length, total: Object.keys(results).length });
	const GRASP: Record<Grasp, string> = { solid: 'Solid', unsure: 'Plays it, unsure why', missed: 'Missed' };
	const mark = (r: boolean | undefined) => (r === undefined ? '–' : r ? 'Right' : 'Wrong');
</script>

<div class="split">
	<section>
		<div class="boardwrap">
			<Board position={view.position} lastMove={view.lastMove} orientation={view.orientation} interactive={!finished && !answered && !busy && q?.kind !== 'why'} {onmove} arrows={view.arrows} you={tree.side} />
		</div>
		{#if q && !finished}
			<p class="muted turnline">{q.kind === 'why' ? `After ${numbered(q.step.move)}` : `${Side(view.position.turn)} to move`}</p>
		{/if}
	</section>

	<section>
		{#if data.campaign}<CampaignHead side={tree.side} place={data.campaign} title="Drill: {name}" />{/if}
		<div class="card">
			{#if !campaign}
				<div class="head">
					<h1>Drill: {name}</h1>
					<a href="/o/{id}?at={encodeURIComponent(at)}">{finished ? 'Back to the line' : 'Stop drill'}</a>
				</div>
			{/if}
			<div class="line">{lineText(steps)}</div>
			{#if !finished}
				<div class="progress" role="progressbar" aria-label="Drill progress" aria-valuemin={0} aria-valuemax={queue.length} aria-valuenow={index}><span style:width="{(100 * index) / queue.length}%"></span></div>
				<p class="muted small">Question {index + 1} of {queue.length}</p>
				{#if missedOne}
					<p class="small">After a miss this drill can't {campaign ? 'grow' : 'pass'} the line. Carry on for practice, or <button class="link" onclick={again}>start again</button>.</p>
				{/if}
			{/if}
		</div>

		{#if !queue.length}
			<div class="card"><p>This line has no moves for you as {Side(tree.side)} to drill.</p></div>
		{:else if !finished && q.kind === 'recall'}
			<div class="card">
				<h2><span class="tag ask">Play the move</span>{#if q.retry}<span class="muted small">Second look</span>{/if}</h2>
				{#if !answered}
					<p class="prompt">{asking}</p>
					<p class="muted">You get one try. If you miss, you’re shown the move, and it comes back once more at the end of this drill.</p>
					{#if note}<p class="bad">{note}</p>{/if}
					<div class="bar"><button onclick={() => recall(q, '')}>I don’t know</button></div>
				{:else if answered.kind === 'recall' && answered.correct}
					<p class="good">Right: {numbered(q.step.move)}.</p>
				{:else}
					<p><span class="bad">The move is {numbered(q.step.move)}.</span> {note}</p>
					{#if q.step.move.explanation?.idea}<p>{q.step.move.explanation.idea}</p>{/if}
					<div class="bar"><button class="primary" onclick={next}>Next question</button></div>
				{/if}
			</div>
		{:else if !finished && q.kind === 'why'}
			{@const choices = choicesFor(q.step)}
			<div class="card">
				<h2><span class="tag why">Why?</span></h2>
				<p class="prompt">{asking}</p>
				{#if choices}
					<div class="options">
						{#each choices as choice, i (i)}
							{@const state = !answered ? '' : choice.right ? 'right' : answered.kind === 'why' && answered.picked === i ? 'wrong' : 'dim'}
							<button class="option {state}" disabled={!!answered} onclick={() => pick(i)}>
								<b>{'ABCD'[i]}</b><span>{choice.text}</span>
								{#if state === 'right'}<em class="good">Answer</em>{:else if state === 'wrong'}<em class="bad">Your pick</em>{/if}
							</button>
						{/each}
					</div>
					{#if answered}
						{#if q.step.move.explanation?.idea}<p class="explain">{q.step.move.explanation.idea}</p>{/if}
						<div class="bar"><button class="primary" onclick={next}>Next question</button></div>
					{/if}
				{:else}
					<p class="muted">Writing the answers to choose from. The first time takes up to a minute or two.</p>
					<div class="bar"><button onclick={next}>Skip it</button></div>
				{/if}
			</div>
		{:else if !finished && q.kind === 'skip'}
			<div class="card">
				<h2><span class="tag punish">What if I skip it?</span></h2>
				<p class="swap">Course: <s>{numbered(q.step.move)}</s> → Suppose: <b>{numbered(q.error)}</b></p>
				{#if !answered}
					<p class="prompt">{asking}</p>
					<p class="muted">The board has turned round to {Side(opponent)}’s side. Play the move: any move about as strong as the engine’s best counts.</p>
					{#if busy}<p class="muted">Checking your move…</p>{/if}
					{#if error}<p class="bad">{error}</p>{/if}
					<div class="bar"><button onclick={() => { answered = { kind: 'skip', ok: false, san: '' }; record(q, false); }}>I don’t see it</button></div>
				{:else if answered.kind === 'skip'}
					<p>
						{#if answered.ok}<span class="good">Right.</span> {answered.san} punishes it.
						{:else}<span class="bad">{answered.san ? `${answered.san} lets ${Side(tree.side)} off.` : 'Here it is.'}</span> The punishment is {numbered(q.punish)}.{/if}
					</p>
					{#if q.error.explanation?.punish}<p>{q.error.explanation.punish}</p>{/if}
					<p class="explain"><b>That’s what {numbered(q.step.move)} avoids.</b>{#if q.step.move.explanation?.idea}{' '}{q.step.move.explanation.idea}{/if}</p>
					<div class="bar">
						{#if line.length > 1}<button onclick={showLine} disabled={showing !== undefined && showing < line.length - 1}>Show the line</button>{/if}
						<button class="primary" onclick={next}>Next question</button>
					</div>
				{/if}
			</div>
		{:else if finished}
			<div class="card">
				<h2>Drill results <span class="muted">{score.right} of {score.total} right first time</span></h2>
				{#if passed}
					<p><b class="good">Line {campaign ? 'grown' : 'passed'}.</b> Every question was right first time.</p>
				{:else if passed === false}
					<p class="muted small">Get every question right first time to {campaign ? 'grow' : 'pass'} the line.</p>
				{/if}
				{#if campaign}
					<div class="bar">
						{#if passed}
							<CampaignNext side={tree.side} />
						{:else if passed === false}
							<button class="primary" onclick={again}>Drill again</button>
							<a class="button" href={learnLink}>Look at it again in Learn</a>
						{/if}
					</div>
				{/if}
				<div class="scroll">
					<table>
						<thead><tr><th scope="col">Move</th><th scope="col">Play it</th><th scope="col">Why?</th><th scope="col">Skip it</th><th scope="col">Grasp</th></tr></thead>
						<tbody>
							{#each rows as row (keyOf(row.s))}
								<tr>
									<td><b>{numbered(row.s.move)}</b></td>
									{#each [row.recall, row.why, row.skip] as r, i (i)}<td class={r === undefined ? 'muted' : r ? 'good' : 'bad'}>{mark(r)}</td>{/each}
									<td><span class="tag grasp-{row.grasp}">{GRASP[row.grasp]}</span></td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
				<p class="muted small">A dash means that move had no question of that kind. Skip it only appears where the course knows a tempting mistake in place of the move, and you've seen it in Learn.</p>
			</div>
			<div class="card">
				<h2>What this changes</h2>
				<ul>
					{#each rows.filter((r) => (r.why || r.skip) && r.s.move.mastery < 2) as row (keyOf(row.s))}<li><b>{numbered(row.s.move)}</b> is now Understood.</li>{/each}
					{#each rows.filter((r) => r.recall === false) as row (keyOf(row.s))}<li><b>{numbered(row.s.move)}</b> comes back in Review soon.</li>{/each}
					<li>Every move you played counts as a review.</li>
				</ul>
			</div>
			{#if !campaign}
				<div class="bar">
					<button class="primary" onclick={again}>Drill again</button>
					<a class="button" href="/o/{id}/reach?at={encodeURIComponent(at)}">Reach this position</a>
					<a class="button" href="/o/{id}?at={encodeURIComponent(at)}">Back to the line</a>
				</div>
			{/if}
		{/if}
	</section>
</div>

<style>
	.head {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
		gap: 12px;
		flex-wrap: wrap;
	}
	.head h1 {
		font-size: 18px;
	}
	.progress {
		height: 6px;
		background: var(--line);
		border-radius: 3px;
		overflow: hidden;
	}
	.progress span {
		display: block;
		height: 100%;
		background: var(--main);
	}
	.small {
		font-size: 13px;
		margin: 6px 0 0;
	}
	.link {
		background: none;
		border: none;
		padding: 0;
		color: var(--variant);
		text-decoration: underline;
	}
	.turnline {
		margin: 8px 0 0;
		font-size: 14px;
	}
	.prompt {
		font-size: 17px;
		font-weight: 600;
	}
	.tag.ask {
		background: var(--variant);
	}
	.tag.why {
		background: var(--trunk);
	}
	.swap {
		background: var(--bg);
		border: 1px solid var(--line);
		border-radius: 6px;
		padding: 8px 12px;
		font-size: 14px;
	}
	.swap s {
		color: var(--muted);
	}
	.swap b {
		color: var(--mistake);
	}
	.options {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.option {
		display: flex;
		gap: 10px;
		align-items: flex-start;
		text-align: left;
		padding: 9px 12px;
	}
	.option:disabled {
		opacity: 1;
	}
	.option b {
		flex: none;
		width: 18px;
	}
	.option em {
		margin-left: auto;
		flex: none;
		font-style: normal;
		font-size: 12px;
		text-transform: uppercase;
		letter-spacing: 0.04em;
	}
	.option.right {
		border: 2px solid var(--main);
	}
	.option.wrong {
		border: 2px solid var(--blunder);
	}
	.option.dim {
		color: var(--muted);
	}
	.explain {
		border-top: 1px solid var(--line);
		margin-top: 12px;
		padding-top: 12px;
	}
	.scroll {
		overflow-x: auto;
	}
	.tag.grasp-solid {
		background: var(--main);
	}
	.tag.grasp-unsure {
		background: var(--mistake);
	}
	.tag.grasp-missed {
		background: var(--blunder);
	}
	ul {
		margin: 0;
		padding-left: 18px;
	}
</style>
