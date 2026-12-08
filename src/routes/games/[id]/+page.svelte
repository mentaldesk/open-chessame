<script lang="ts">
	import AiNeeded from '#lib/components/AiNeeded.svelte';
	import Board from '#lib/components/Board.svelte';
	import Coach from '#lib/components/Coach.svelte';
	import EvalBar from '#lib/components/EvalBar.svelte';
	import OverlayToggles from '#lib/components/OverlayToggles.svelte';
	import { HELP_NAME, counts } from '#lib/coaching.ts';
	import { movesText } from '#lib/levels.ts';
	import { post, winShare } from '#lib/line.ts';
	import { narrator } from '#lib/narrator.svelte.ts';
	import { studyOverlays as overlays } from '#lib/overlays.svelte.ts';
	import { untrack } from 'svelte';
	import type { Explanation, Slip } from '#lib/server/slips.ts';
	import type { BoardPosition } from '#lib/types.ts';

	interface Step { san: string; uci: string; position: BoardPosition }
	interface EngineLine { san: string; cp: number; moves: Step[] }
	interface Analysed { position: BoardPosition; moved: { san: string; uci: string } | null; lines: EngineLine[]; compare: EngineLine | null }
	interface Frame { position: BoardPosition; san?: string; last?: string; lines?: EngineLine[] }

	let { data } = $props();
	const game = $derived(data.game);
	const total = $derived(data.moves.length);
	let at = $state(untrack(() => Math.min(data.at, data.moves.length)));
	let analysis = $state<{ from: number; frames: Frame[]; compare: EngineLine | null; busy: boolean; error?: string } | undefined>();
	let shown = $state<{ key: string; line: Step[]; step: number; cp?: number } | undefined>();
	let showing = $state(false);
	let written = $state<Record<number, Explanation | string>>({});
	let list = $state<HTMLElement>();

	const mine = (ply: number) => (ply % 2 === 1) === (game.color === 'white');
	const label = (ply: number, san: string) => `${Math.ceil(ply / 2)}${ply % 2 ? '.' : '...'} ${san}`;
	const stepLabel = (from: number, i: number, san: string) => label(from + i + 1, san).replace(/^(\d+)\.\.\. /, i ? '' : '$1... ');
	const current = $derived(data.moves[at - 1]);
	const next = $derived(data.moves[at]);
	const here = $derived(data.positions[at]);
	const slips = $derived(data.moves.filter((m) => m.mark && mine(m.ply)));
	const slip = $derived<Slip | undefined>(data.slips.find((s) => s.ply === at));
	const serious = $derived(!!current && mine(current.ply) && (current.mark === 'mistake' || current.mark === 'blunder'));
	const lineFrame = $derived(shown?.line[shown.step]);
	const why = $derived(slip ? (slip.explanation ?? written[slip.ply]) : undefined);
	const who = $derived(current && mine(current.ply) ? 'Your opponent' : 'You');
	const rows = $derived(Array.from({ length: Math.ceil(total / 2) }, (_, i) => [data.moves[2 * i], data.moves[2 * i + 1]]));
	const pawns = (cp: number) => (Math.abs(cp) >= 9000 ? 'mate' : (cp > 0 ? '+' : '') + (cp / 100).toFixed(1));

	const W = 600;
	const H = 130;
	const chances = $derived([20, ...data.moves.map((m) => m.cp)].map((cp) => (game.color === 'white' ? winShare(cp) : 100 - winShare(cp))));
	const x = (ply: number) => (total ? (ply / total) * W : 0);
	const y = (chance: number) => H * (1 - chance / 100);
	const curve = $derived(chances.map((c, i) => `${x(i).toFixed(1)},${y(c).toFixed(1)}`).join(' '));
	const realm = { white: 'forest', black: 'sea' } as const;
	const mineRealm = $derived(realm[game.color as 'white' | 'black']);
	const theirRealm = $derived(mineRealm === 'forest' ? 'sea' : 'forest');

	const frame = $derived(analysis?.frames.at(-1));
	const analysedPly = $derived(analysis ? analysis.from + analysis.frames.length - 1 : at);
	const cp = $derived(shown?.cp ?? (analysis ? (frame?.lines?.[0]?.cp ?? current?.cp ?? 20) : (current?.cp ?? 20)));

	function go(ply: number) {
		narrator.stop();
		showing = false;
		at = Math.max(0, Math.min(total, ply));
		analysis = undefined;
		shown = undefined;
	}

	const voiceKey = $derived(slip ? `slip:${game.id}:${slip.ply}` : '');
	const voiceQuery = $derived(slip ? `game=${game.id}&ply=${slip.ply}${serious && (slip.explanation || data.ai) ? '&detail=full' : ''}` : '');

	$effect(() => {
		if (!voiceKey || !serious || !narrator.on || !data.speech) return;
		const [key, query] = [voiceKey, voiceQuery];
		const timer = setTimeout(() => narrator.say(key, query), 900);
		return () => clearTimeout(timer);
	});

	function show(key: string, line: Step[], step: number, cp?: number) {
		shown = { key, line, step, cp };
	}

	function stepLine(by: number) {
		if (shown) shown.step = Math.max(0, Math.min(shown.line.length - 1, shown.step + by));
	}

	$effect(() => {
		const ply = slip?.ply;
		if (!ply || !serious || slip?.explanation || !data.ai || untrack(() => written[ply])) return;
		const timer = setTimeout(async () => {
			written[ply] = 'Writing an explanation…';
			try {
				written[ply] = await post<Explanation>('/api/analyse', { action: 'explain', game: game.id, ply });
			} catch (e) {
				written[ply] = `Could not explain this move: ${(e as Error).message}`;
			}
		}, 900);
		return () => clearTimeout(timer);
	});

	$effect(() => {
		void at;
		list?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest' });
	});

	function scrub(e: PointerEvent) {
		if (e.type === 'pointermove' && !(e.buttons & 1)) return;
		const box = (e.currentTarget as SVGElement).getBoundingClientRect();
		go(Math.round(((e.clientX - box.left) / box.width) * total));
	}

	function onwheel(e: WheelEvent) {
		e.preventDefault();
		go(at + Math.sign(e.deltaY || e.deltaX));
	}

	function onkey(e: KeyboardEvent) {
		if (showing) return;
		if (e.target instanceof HTMLTextAreaElement) return;
		if (e.key === 'Escape') shown = undefined;
		else if (e.key === 'ArrowLeft') shown ? stepLine(-1) : go(at - 1);
		else if (e.key === 'ArrowRight') shown ? stepLine(1) : go(at + 1);
	}

	async function analyse(from = at) {
		at = from;
		const start = data.positions[from];
		shown = undefined;
		analysis = { from, frames: [], compare: null, busy: true };
		try {
			const r = await post<Analysed>('/api/analyse', { fen: start.position.fen, compare: data.positions[from + 1]?.last });
			analysis = { from, frames: [{ position: r.position, last: start.last ?? undefined, lines: r.lines }], compare: r.compare, busy: false };
		} catch (e) {
			analysis = { from, frames: [], compare: null, busy: false, error: (e as Error).message };
		}
	}

	async function tryMove(uci: string) {
		const a = analysis;
		if (!a?.frames.length) return;
		const followed = shown ? shown.line.slice(0, shown.step + 1) : [];
		shown = undefined;
		a.frames.push(...followed.map((s) => ({ position: s.position, san: s.san, last: s.uci })));
		a.busy = true;
		try {
			const r = await post<Analysed>('/api/analyse', { fen: a.frames.at(-1)!.position.fen, uci });
			a.frames.push({ position: r.position, san: r.moved?.san, last: r.moved?.uci, lines: r.lines });
		} catch (e) {
			a.error = (e as Error).message;
		}
		a.busy = false;
	}

	async function takeBack() {
		const a = analysis;
		if (!a) return;
		shown = undefined;
		a.frames.pop();
		const last = a.frames.at(-1);
		if (!last || last.lines) return;
		a.busy = true;
		try {
			last.lines = (await post<Analysed>('/api/analyse', { fen: last.position.fen })).lines;
		} catch (e) {
			a.error = (e as Error).message;
		}
		a.busy = false;
	}
</script>

<svelte:window onkeydown={onkey} />

{#if showing && slip}<Coach query={`game=${game.id}&ply=${slip.ply}`} orientation={game.color} onclose={() => (showing = false)} />{/if}

<div class="split">
	<section>
		<div class="boardwrap">
			<EvalBar {cp} orientation={game.color} />
			{#if analysis && frame}
				<Board position={(lineFrame ?? frame).position} lastMove={lineFrame?.uci ?? frame.last} orientation={game.color} interactive={!analysis.busy} onmove={tryMove} {overlays} />
			{:else if lineFrame}
				<Board position={lineFrame.position} lastMove={lineFrame.uci} orientation={game.color} interactive={false} {overlays} />
			{:else}
				<Board position={here.position} lastMove={here.last ?? undefined} orientation={game.color} interactive={false}
					arrows={slip?.punish.length ? [{ uci: slip.punish[0].uci, brush: 'red' }] : []} {overlays} />
			{/if}
		</div>
		<div class="bar">
			<button onclick={() => go(0)}>Start</button>
			<button onclick={() => go(at - 1)}>← Back</button>
			<button onclick={() => go(at + 1)}>Forward →</button>
			<button onclick={() => go(total)}>End</button>
			<OverlayToggles {overlays} />
		</div>
		<h2 class="tide-title">The tide of the game</h2>
		<div class="card chart">
			<svg viewBox="0 0 {W} {H}" preserveAspectRatio="none" role="slider" tabindex="0" aria-label="Position in the game" aria-valuemin="0" aria-valuemax={total} aria-valuenow={at}
				onpointerdown={scrub} onpointermove={scrub} {onwheel}>
				<defs>
					<clipPath id="above"><rect width={W} height={H / 2} /></clipPath>
					<clipPath id="below"><rect y={H / 2} width={W} height={H / 2} /></clipPath>
				</defs>
				<polygon class="tide {mineRealm}" points="0,{H / 2} {curve} {W},{H / 2}" clip-path="url(#above)" />
				<polygon class="tide {theirRealm}" points="0,{H / 2} {curve} {W},{H / 2}" clip-path="url(#below)" />
				<line class="half" x1="0" x2={W} y1={H / 2} y2={H / 2} />
				<polyline class="curve" points={curve} />
				<line class="cursor" x1={x(at)} x2={x(at)} y1="0" y2={H} />
			</svg>
			{#each slips as m (m.ply)}
				<button class="pin {m.mark}" style:left="{(x(m.ply) / W) * 100}%" style:top="{(y(chances[m.ply]) / H) * 100}%" title="{label(m.ply, m.san)}: {m.mark}" aria-label="{label(m.ply, m.san)}: {m.mark}" onclick={() => go(m.ply)}></button>
			{/each}
		</div>
		<p class="muted small">Your winning chances, move by move. Above the line the {mineRealm} holds; below it the {theirRealm} comes in. Drag or scroll on the chart to move through the game; dots are your slips.</p>
	</section>
	<section>
		<h1>{game.color === 'white' ? 'You' : game.opponent} – {game.color === 'black' ? 'You' : game.opponent}</h1>
		<p class="muted">{new Date(game.played_at).toLocaleDateString()} · {game.opening ?? 'Unnamed opening'} · {game.result}</p>

		{#if analysis}
			<div class="card">
				<h2>Analysis after {at ? label(at, data.moves[at - 1].san) : 'the starting position'}</h2>
				{#if analysis.frames.length > 1}
					<p>Your line: {movesText(analysis.frames.slice(1).map((f) => f.san ?? ''), analysis.from)}</p>
				{:else if next && analysis.compare}
					{@const compare = analysis.compare}
					<p>In the game: <b>{label(next.ply, next.san)}</b> {#if next.mark}<span class="tag {next.mark}">{next.mark}</span>{/if} ({pawns(compare.cp)})</p>
					<div class="steps">
						<span class="what">What follows</span>
						{#each compare.moves as m, i (i)}
							<button class="ply" aria-pressed={shown?.key === 'game' && shown.step === i} onclick={() => show('game', compare.moves, i, compare.cp)}>{stepLabel(analysedPly, i, m.san)}</button>
						{/each}
					</div>
				{/if}
				{#if analysis.error}<p class="bad">{analysis.error}</p>{/if}
				{#if frame?.lines?.length}
					<p><b>The engine's choices here</b></p>
					<table><tbody>
						{#each frame.lines as l, n (l.san)}
							<tr><td><b>{l.san}</b></td><td>{pawns(l.cp)}</td><td><div class="steps">
								{#each l.moves as m, i (i)}
									<button class="ply" aria-pressed={shown?.key === `engine${n}` && shown.step === i} onclick={() => show(`engine${n}`, l.moves, i, l.cp)}>{stepLabel(analysedPly, i, m.san)}</button>
								{/each}
							</div></td></tr>
						{/each}
					</tbody></table>
				{:else if analysis.busy}
					<p class="muted">Analysing…</p>
				{:else if frame?.lines}
					<p class="muted">The game is over in this position.</p>
				{/if}
				{#if shown}<p class="muted small">← → to step, Esc to close. Play a move on the board to carry on from there.</p>{/if}
				<div class="bar">
					{#if analysis.frames.length > 1}
						<button onclick={takeBack} disabled={analysis.busy}>Take back</button>
					{/if}
					<button onclick={() => go(at)}>Back to the game</button>
				</div>
				<p class="muted small">Play moves for either side on the board to try ideas. Evaluations are in pawns, + favours White, depth 16.</p>
			</div>
		{:else}
			<div class="card">
				{#if current}
					<h2>{label(current.ply, current.san)}
						{#if current.mark}<span class="tag {current.mark}">{current.mark}</span>{/if}</h2>
					{#if slip}
						<p><b>{slip.summary}</b></p>
						{#if slip.unpunished && next}<p>{who} missed it and played {next.san}.</p>{/if}
						{#if typeof why === 'string'}
							<p class="muted">{why}</p>
						{:else if why}
							<p>{why.beats.map((b) => b.say).join(' ')}</p>
						{:else if serious && !data.ai}
							<AiNeeded what="A written explanation of this mistake" />
						{/if}
						{#each [['punish', 'What punishes it', slip.punishEnd], ['better', 'What was better', slip.betterEnd]] as const as [which, title, end] (which)}
							{#if slip[which].length}
								<div class="steps" class:open={shown?.key === which}>
									<span class="what">{title}</span>
									{#each slip[which] as f, i (i)}
										<button class="ply" aria-pressed={shown?.key === which && shown.step === i} onclick={() => show(which, slip[which], i)}>{stepLabel(which === 'better' ? at - 1 : at, i, f.san)}</button>
									{/each}
									{#if shown?.key === which}<span class="muted small">{shown.step === slip[which].length - 1 ? `At the end: ${end}` : '← → to step, Esc to close'}</span>{/if}
								</div>
							{/if}
						{/each}
					{/if}
					<p class="muted small">Evaluation after the move: {pawns(current.cp)} (+ favours White).{#if current.mark} It gave away {Math.round(current.win_drop)} points of winning chance.{/if}</p>
					{#if data.help[current.ply]}
						{@const help = data.help[current.ply]}
						<p class="muted small">You had {HELP_NAME[help]} from the coach before this move, so {counts(help).sparred ? 'it can count as Sparred but not as Proven' : "it doesn't count towards Sparred or Proven"}.</p>
					{/if}
				{:else}
					<p class="muted">Move through the game with the chart, the buttons or the arrow keys.</p>
				{/if}
				<div class="bar">
					{#if shown}<button class="primary" onclick={() => (shown = undefined)}>Back to the game</button>{/if}
					{#if slip && serious && data.speech}
						<button class="primary" onclick={() => (showing = true)}>Show me</button>
					{:else if slip && data.speech}
						{#if narrator.speaking === voiceKey}
							<button onclick={() => narrator.stop()}>{narrator.loading ? 'Preparing…' : 'Stop'}</button>
						{:else}
							<button onclick={() => narrator.say(voiceKey, voiceQuery, true)}>Hear it</button>
						{/if}
					{/if}
					{#if serious}<a class="button" href="/games/drill?game={game.id}&ply={at}">Try this position again</a>{/if}
					{#if current?.mark}<button onclick={() => analyse(at - 1)}>Other moves here</button>{/if}
					<button onclick={() => analyse()}>Analyse from here</button>
					{#if here.course}<a class="button" href="/o/{here.course.id}?at={encodeURIComponent(here.course.epd)}">Study this position in the {here.course.name}</a>{/if}
				</div>
			</div>
		{/if}

		<div class="card movelist" bind:this={list}>
			<table>
				<tbody>
					{#each rows as [white, black], i (i)}
						<tr>
							<td class="muted">{i + 1}.</td>
							{#each [white, black] as m, j (j)}
								<td>{#if m}<button class="ply {m.mark}" class:helped={!!data.help[m.ply]} aria-pressed={at === m.ply} onclick={() => go(m.ply)}
									title={data.help[m.ply] ? `You had ${HELP_NAME[data.help[m.ply]]} from the coach` : undefined}>{m.san}</button>{/if}</td>
							{/each}
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
		<p class="muted small">Marks follow Lichess: a move that gives away 5, 10 or 15 points of winning chance is an inaccuracy, mistake or blunder. Engine depth 12.</p>
		{#if Object.keys(data.help).length}<p class="muted small">Moves underlined with dots are ones the coach helped with.</p>{/if}
	</section>
</div>

<style>
	.small {
		font-size: 13px;
	}
	.steps {
		display: flex;
		flex-wrap: wrap;
		gap: 2px 4px;
		align-items: baseline;
		margin-bottom: 6px;
	}
	.steps .what {
		font-weight: 600;
		margin-right: 4px;
	}
	.steps .ply {
		text-decoration: underline;
	}
	.chart {
		position: relative;
		padding: 0;
		margin-top: 12px;
		margin-bottom: 6px;
		overflow: hidden;
	}
	svg {
		display: block;
		width: 100%;
		height: 130px;
		cursor: ew-resize;
		touch-action: none;
	}
	.tide-title {
		margin: 16px 0 0;
	}
	.chart svg {
		background: rgb(5 11 13 / 0.5);
	}
	.tide.forest {
		fill: color-mix(in srgb, var(--white-side) 70%, transparent);
	}
	.tide.sea {
		fill: color-mix(in srgb, var(--black-side) 65%, transparent);
	}
	.curve {
		fill: none;
		stroke: var(--ink);
		stroke-width: 1.5;
		vector-effect: non-scaling-stroke;
	}
	.half {
		stroke: var(--line);
		stroke-dasharray: 4 4;
		vector-effect: non-scaling-stroke;
	}
	.cursor {
		stroke: var(--variant);
		stroke-width: 2;
		vector-effect: non-scaling-stroke;
	}
	.pin {
		position: absolute;
		width: 10px;
		height: 10px;
		padding: 0;
		border-radius: 50%;
		border: 1.5px solid var(--panel);
		transform: translate(-50%, -50%);
	}
	.pin.inaccuracy {
		background: var(--variant);
	}
	.pin.mistake {
		background: var(--mistake);
	}
	.pin.blunder {
		background: var(--blunder);
	}
	.movelist {
		max-height: 300px;
		overflow: auto;
	}
	.ply {
		border: none;
		background: none;
		padding: 0 4px;
	}
	.ply.inaccuracy {
		color: var(--variant);
	}
	.ply.mistake {
		color: var(--mistake);
	}
	.ply.blunder {
		color: var(--blunder);
	}
	.ply.helped {
		text-decoration: underline dotted;
	}
	.ply[aria-pressed='true'] {
		background: var(--ink);
		color: var(--bg);
	}
</style>
