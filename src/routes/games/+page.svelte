<script lang="ts">
	import { onMount } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import CourseBar from '#lib/components/CourseBar.svelte';
	import Deviations from '#lib/components/Deviations.svelte';
	import ExplainingNote from '#lib/components/ExplainingNote.svelte';
	import Icicle, { type Selection } from '#lib/components/Icicle.svelte';
	import { tallyText } from '#lib/heat.ts';
	import { movesText } from '#lib/levels.ts';
	import { post } from '#lib/line.ts';

	let { data } = $props();
	const report = $derived(data.report);
	let busy = $state(false);
	let message = $state('');
	let selected = $state<Selection>();
	const shown = $derived(selected ? data.games.filter((g) => selected!.node.ids.includes(g.id)) : data.games);
	const TABS = [['overview', 'Overview'], ['openings', 'Openings'], ['games', 'Games'], ['deviations', 'Deviations']] as const;
	const tab = $derived(TABS.find(([key]) => key === page.url.searchParams.get('tab'))?.[0] ?? 'overview');
	const PER_PAGE = 13;
	let wantedPage = $state(0);
	const pages = $derived(Math.max(1, Math.ceil(shown.length / PER_PAGE)));
	const gamesPage = $derived(Math.min(wantedPage, pages - 1));
	const listed = $derived(shown.slice(gamesPage * PER_PAGE, (gamesPage + 1) * PER_PAGE));
	const side = $derived(selected?.view === 'black' ? 'black' : 'white');
	const deepest = $derived(Math.max(1, ...data.games.map((g) => g.course?.plies ?? 0)));
	const worst = $derived(Math.max(0.1, ...data.profile.phases.flatMap((p) => [p.inaccuracies, p.mistakes, p.blunders])) / Math.max(1, data.profile.games));
	const palette = ['#7cc35f', '#3fb6c4', '#d9a441', '#e0705a', '#9b7fd0', '#5f9bd8', '#c78bb0', '#8fc2d2', '#b9a77a', '#6e8f7a'];
	const slipTotal = $derived(Math.max(1, data.profile.patterns.reduce((sum, p) => sum + p.count, 0)));
	const slices = $derived.by(() => {
		let from = 0;
		return data.profile.patterns.map((p, i) => {
			const to = from + p.count / slipTotal;
			const colour = p.theme === 'unexplained' ? '#4a585c' : palette[i % palette.length];
			const slice = { ...p, colour, share: p.count / slipTotal, path: arc(from, to) };
			from = to;
			return slice;
		});
	});
	let hot = $state<string>();

	function arc(from: number, to: number) {
		const at = (t: number, r: number) => `${(100 + r * Math.sin(2 * Math.PI * t)).toFixed(2)} ${(100 - r * Math.cos(2 * Math.PI * t)).toFixed(2)}`;
		const end = Math.min(to, from + 0.9999);
		const big = end - from > 0.5 ? 1 : 0;
		return `M${at(from, 96)} A96 96 0 ${big} 1 ${at(end, 96)} L${at(end, 54)} A54 54 0 ${big} 0 ${at(from, 54)}Z`;
	}
	const spark = (curve: number[]) => curve.map((c, i) => `${((i / Math.max(1, curve.length - 1)) * 90).toFixed(1)},${(22 - (c / 100) * 22).toFixed(1)}`).join(' ');

	const SITE_NAMES: Record<string, string> = { lichess: 'Lichess', chesscom: 'Chess.com' };

	async function sync() {
		busy = true;
		message = '';
		try {
			const r = await post<{ imported: { site: string; user: string; added: number }[]; errors: string[]; inCourse: number }>('/api/games', {});
			message = [
				...r.imported.map((i) => `${i.site}: ${i.added} new ${i.added === 1 ? 'game' : 'games'} for ${i.user}.`),
				...r.errors.map((e) => `${e}.`),
				`${r.inCourse} games reached an opening in the course.`,
				r.imported.some((i) => i.site === 'Chess.com') ? 'Chess.com can take up to a day to publish a game you have just finished.' : '',
			].filter(Boolean).join(' ');
			await invalidateAll();
		} catch (error) {
			message = `Sync failed: ${(error as Error).message}`;
		}
		busy = false;
	}

	onMount(() => {
		if (data.syncDue) sync();
	});
</script>

<div class="head">
	<h1>My games</h1>
	<nav class="tabs" aria-label="My games">
		{#each TABS as [key, label] (key)}
			<a href="?tab={key}" aria-current={tab === key ? 'page' : undefined} data-sveltekit-noscroll>{label}{#if key === 'deviations' && report.deviations.length}<span class="n">{report.deviations.length}</span>{/if}</a>
		{/each}
	</nav>
	<div class="actions">
		<button class="primary" onclick={sync} disabled={busy || !data.accounts.length}>{busy ? 'Syncing…' : 'Sync now'}</button>
		<a class="button" href="/games/drill">Try your mistakes again</a>
	</div>
</div>
<div class="sub">
	<span class="muted">{report.total} games: those you play here{data.accounts.length ? `, and your standard games from ${data.accounts.map((a) => `${a.name} (${a.user})`).join(' and ')}` : ''}.</span>
	{#if busy}<span>Bringing in your new games and analysing them…</span>{:else if message}<span>{message}</span>{/if}
	<ExplainingNote />
</div>
{#if !data.accounts.length}
	<p class="muted small">Add your Lichess or Chess.com username on your <a href="/profile">Profile</a> to bring in your games.</p>
{/if}

{#if report.total}
	{#if tab === 'overview'}
		<div class="overview">
			<div class="column">
				<div class="card">
					<h2>Your play <span class="muted">{data.profile.games} finished games</span></h2>
					<h3>Results by colour</h3>
					{#each data.profile.byColor as c (c.color)}
						<div class="stat">
							<span class="who">As {c.color === 'white' ? 'White' : 'Black'}</span>
							<div class="stack" title="{c.wins} won, {c.draws} drawn, {c.losses} lost">
								{#each [['win', c.wins], ['draw', c.draws], ['loss', c.losses]] as const as [kind, n] (kind)}
									{#if n}<div class={kind} style:flex-grow={n}>{n}</div>{/if}
								{/each}
							</div>
						</div>
					{/each}
					<p class="muted small">Won, drawn and lost, out of {data.profile.games} finished games.</p>
				</div>
				<div class="card">
					<h3>Your slips per game, by stage</h3>
					<div class="grid">
						<span></span>{#each ['Inaccuracies', 'Mistakes', 'Blunders'] as h (h)}<span class="muted small">{h}</span>{/each}
						{#each data.profile.phases as p (p.phase)}
							<span class="small">{p.phase}</span>
							{#each [p.inaccuracies, p.mistakes, p.blunders] as n, i (i)}
								{@const rate = n / Math.max(1, data.profile.games)}
								<span class="cell" style:background="color-mix(in srgb, var({['--variant', '--mistake', '--blunder'][i]}) {Math.round((70 * rate) / worst)}%, var(--hover))">{rate.toFixed(1)}</span>
							{/each}
						{/each}
					</div>
					<p class="muted small">Darker means more of them. Compare down a column to see where in the game they happen.</p>
				</div>
			</div>
			<div class="card">
				<h3>What went wrong in your mistakes and blunders</h3>
				<div class="causes">
					<div class="side">
						<svg class="pie" viewBox="0 0 200 200" role="img" aria-label="Share of mistakes by cause">
							{#each slices as s (s.theme)}
								<path d={s.path} fill={s.colour} class:dim={hot && hot !== s.theme} role="presentation" onmouseenter={() => (hot = s.theme)} onmouseleave={() => (hot = undefined)}>
									<title>{s.name}: {s.count} ({Math.round(100 * s.share)}%)</title>
								</path>
							{/each}
							{#if slices.find((s) => s.theme === hot)}
								{@const s = slices.find((s) => s.theme === hot)!}
								<text x="100" y="104" class="big">{Math.round(100 * s.share)}%</text>
								<text x="100" y="122" class="what">{s.count} of {slipTotal}</text>
							{:else}
								<text x="100" y="104" class="big">{slipTotal}</text>
								<text x="100" y="122" class="what">mistakes</text>
							{/if}
						</svg>
						{#if slices.find((s) => s.theme === hot)}
							{@const s = slices.find((s) => s.theme === hot)!}
							<p class="advice"><b>{s.name}</b><br />{s.advice}</p>
						{:else}
							<p class="advice muted">Point at a cause to see how to avoid it.</p>
						{/if}					</div>
					<div>
						{#each slices as s (s.theme)}
							<div class="theme" class:hot={hot === s.theme} role="presentation" onmouseenter={() => (hot = s.theme)} onmouseleave={() => (hot = undefined)}>
								<span class="swatch" style:background={s.colour}></span>
								<span>{s.name}</span>
								<span class="count">{s.count}</span>
								<a href="/games/drill?theme={s.theme}">Practise</a>
							</div>
						{/each}
					</div>
				</div>
				<p class="muted small" style="margin-top:8px">The chart names the main thing that went wrong in each mistake, judged from the engine's lines. A mistake often has more than one cause; only one is counted.</p>
			</div>
		</div>
	{:else if tab === 'openings'}
		<div class="card">
			<h2>What you play</h2>
			<p class="muted">Each row is one move deeper into your games. Select a move to look closer and to list the games that reached it.</p>
			<Icicle trees={data.played} bind:selected />
			{#if selected}
				<p class="picked">
					<b>{movesText(selected.path)}</b>{selected.node.name ? ` · ${selected.node.name}` : ''} · {tallyText(selected.node)}
					{#if selected.course}<a class="button" href="/o/{selected.course.id}/learn?side={side}">Study the {selected.course.name} as {side === 'white' ? 'White' : 'Black'}</a>{/if}
					<a href="?tab=games">See {shown.length === 1 ? 'the game' : `the ${shown.length} games`}</a>
				</p>
			{/if}
		</div>
	{:else if tab === 'games'}
		<div class="card">
			<h2>Games {#if selected}<span class="muted">after {movesText(selected.path)}{selected.view === 'all' ? '' : ` as ${selected.view === 'white' ? 'White' : 'Black'}`}</span><button onclick={() => (selected = undefined)}>Show all</button>{/if}</h2>
			<table>
				<thead><tr><th>Date</th><th>Opponent</th><th>You</th><th>Result</th><th>Opening</th><th>Moves</th><th title="How many moves the game followed one of your courses">Course</th><th title="Your winning chances from the first move to the last">Game</th><th title="Your inaccuracies, mistakes and blunders">Slips</th><th></th></tr></thead>
				<tbody>
					{#each listed as g (g.id)}
						<tr><td>{new Date(g.played_at).toLocaleDateString()}</td><td>{g.opponent ?? 'Unknown'}{SITE_NAMES[g.source] ? ` (${SITE_NAMES[g.source]})` : ''}</td><td>{g.color}</td>
							<td class={g.result === 'win' ? 'good' : g.result === 'loss' ? 'bad' : ''}>{g.result}</td><td>{g.opening ?? ''}</td><td>{g.moves}</td>
							<td><CourseBar stay={g.course} max={deepest} /></td>
							<td>
								{#if g.curve.length > 1}
									<svg class="spark" viewBox="0 0 90 22" role="img" aria-label="Winning chances through the game">
										<defs>
											<clipPath id="above-{g.id}"><rect width="90" height="11" /></clipPath>
											<clipPath id="below-{g.id}"><rect y="11" width="90" height="11" /></clipPath>
										</defs>
										<polygon class={g.color === 'white' ? 'forest' : 'sea'} points="0,11 {spark(g.curve)} 90,11" clip-path="url(#above-{g.id})" />
										<polygon class={g.color === 'white' ? 'sea' : 'forest'} points="0,11 {spark(g.curve)} 90,11" clip-path="url(#below-{g.id})" />
										<line x1="0" x2="90" y1="11" y2="11" />
										<polyline points={spark(g.curve)} />
									</svg>
								{/if}
							</td>
							<td class="marks">{#if g.blunders === null}—{:else}<span class="inaccuracy">{g.inaccuracies}</span><span class="mistake">{g.mistakes}</span><span class="blunder">{g.blunders}</span>{/if}</td>
							<td><a href="/games/{g.id}">Review</a></td></tr>
					{/each}
				</tbody>
			</table>
			{#if pages > 1}
				<div class="pager">
					<span class="muted">{gamesPage * PER_PAGE + 1}–{Math.min(shown.length, (gamesPage + 1) * PER_PAGE)} of {shown.length}</span>
					<button disabled={gamesPage === 0} onclick={() => (wantedPage = gamesPage - 1)}>Newer</button>
					<button disabled={gamesPage >= pages - 1} onclick={() => (wantedPage = gamesPage + 1)}>Older</button>
				</div>
			{/if}
		</div>
	{:else}
		<div class="card"><Deviations deviations={report.deviations} /></div>
	{/if}
{/if}

<style>
	.head {
		display: flex;
		flex-wrap: wrap;
		gap: 10px 20px;
		align-items: center;
	}
	.tabs {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
	}
	.tabs a {
		color: var(--muted);
		text-decoration: none;
		padding: 5px 12px;
		border-radius: 8px 8px 0 0;
		font: 700 16px var(--label);
		letter-spacing: 0.03em;
		display: flex;
		gap: 6px;
		align-items: center;
	}
	.tabs a:hover {
		color: var(--ink);
	}
	.tabs a[aria-current='page'] {
		color: var(--ink);
		background: rgb(63 182 196 / 0.14);
		box-shadow: inset 0 -2px 0 var(--variant);
	}
	.tabs .n {
		font: 600 12px var(--body);
		background: rgb(236 228 208 / 0.14);
		border-radius: 99px;
		padding: 0 7px;
	}
	.actions {
		margin-left: auto;
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}
	.sub {
		display: flex;
		flex-wrap: wrap;
		gap: 4px 14px;
		align-items: center;
		margin: 6px 0 14px;
		font-size: 14px;
	}
	.overview {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 1.3fr);
		gap: 14px;
		align-items: start;
	}
	.overview .card {
		margin-bottom: 0;
	}
	.column {
		display: grid;
		gap: 14px;
	}
	@media (max-width: 900px) {
		.overview {
			grid-template-columns: 1fr;
		}
	}
	.pager {
		display: flex;
		gap: 8px;
		align-items: center;
		justify-content: flex-end;
		margin-top: 8px;
		font-size: 14px;
	}
	h3 {
		font-size: 14px;
		margin: 0 0 8px;
	}
	.small {
		font-size: 13px;
	}
	.stat {
		display: flex;
		gap: 10px;
		align-items: center;
		margin-bottom: 6px;
	}
	.stat .who {
		width: 70px;
	}
	.stack {
		flex: 1;
		display: flex;
		gap: 2px;
		height: 22px;
	}
	.stack div {
		flex-basis: 0;
		min-width: 18px;
		border-radius: 3px;
		font-size: 12px;
		display: flex;
		align-items: center;
		justify-content: center;
		color: #0a1316;
	}
	.stack .win {
		background: var(--main);
	}
	.stack .draw {
		background: var(--muted);
	}
	.stack .loss {
		background: var(--blunder);
	}
	.grid {
		display: grid;
		grid-template-columns: auto repeat(3, 1fr);
		gap: 3px 6px;
		align-items: center;
	}
	.grid .cell {
		border-radius: 4px;
		text-align: center;
		padding: 5px 0;
		font-variant-numeric: tabular-nums;
	}
	.causes {
		display: grid;
		grid-template-columns: 200px minmax(0, 1fr);
		gap: 20px;
		align-items: start;
	}
	.pie {
		width: 100%;
	}
	.advice {
		margin: 10px 0 0;
		font-size: 13px;
		line-height: 1.4;
		min-height: 6em;
	}
	.pie path {
		stroke: var(--panel);
		stroke-width: 1.5;
		transition: opacity 0.15s;
	}
	.pie path.dim {
		opacity: 0.35;
	}
	.pie text {
		text-anchor: middle;
		fill: var(--ink);
	}
	.pie .big {
		font-size: 30px;
		font-weight: 600;
	}
	.pie .what {
		font-size: 11px;
		fill: var(--muted);
	}
	.theme {
		display: grid;
		grid-template-columns: 12px minmax(0, 1fr) auto auto;
		gap: 12px;
		align-items: center;
		padding: 5px 6px;
		border-bottom: 1px solid var(--line);
		font-size: 14px;
	}
	.theme.hot {
		background: var(--hover);
	}
	.swatch {
		width: 12px;
		height: 12px;
		border-radius: 3px;
	}
	.count {
		font-variant-numeric: tabular-nums;
		font-weight: 600;
	}
	@media (max-width: 640px) {
		.causes {
			grid-template-columns: 1fr;
		}
		.side {
			max-width: 220px;
			margin: 0 auto;
		}
	}
	.spark {
		width: 90px;
		height: 22px;
		display: block;
	}
	.spark .forest {
		fill: color-mix(in srgb, var(--white-side) 70%, transparent);
	}
	.spark .sea {
		fill: color-mix(in srgb, var(--black-side) 65%, transparent);
	}
	.spark line {
		stroke: var(--line);
	}
	.spark polyline {
		fill: none;
		stroke: var(--ink);
		stroke-width: 1.3;
		vector-effect: non-scaling-stroke;
	}
	.marks {
		white-space: nowrap;
	}
	.marks span {
		display: inline-block;
		min-width: 18px;
		margin-right: 3px;
		text-align: center;
		border-radius: 3px;
		font-size: 12px;
		color: #0a1316;
	}
	.marks .inaccuracy {
		background: var(--variant);
	}
	.marks .mistake {
		background: var(--mistake);
	}
	.marks .blunder {
		background: var(--blunder);
	}
	.picked {
		margin-top: 12px;
		display: flex;
		gap: 10px;
		align-items: center;
		flex-wrap: wrap;
	}
</style>
