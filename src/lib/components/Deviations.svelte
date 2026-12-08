<script lang="ts">
	import { tick } from 'svelte';
	import type { Deviation } from '#lib/server/games.ts';
	import MiniBoard from './MiniBoard.svelte';

	let { deviations }: { deviations: Deviation[] } = $props();

	const PER_PAGE = 10;
	const PLAYED = 'var(--blunder)';
	const BEST = 'var(--variant)';
	const WHO = [['all', 'Everyone'], ['me', 'Your moves'], ['them', 'Opponent’s moves']] as const;

	let course = $state('');
	let who = $state<(typeof WHO)[number][0]>('all');
	let pageIndex = $state(0);
	let picked = $state.raw<Deviation>();
	let detail = $state<HTMLElement>();

	const courses = $derived([...Map.groupBy(deviations, (d) => d.course)].map(([id, list]) => ({ id, name: list[0].name, count: list.length })));
	const shown = $derived(deviations.filter((d) => (!course || d.course === course) && (who === 'all' || d.byMe === (who === 'me'))));
	const pages = $derived(Math.max(1, Math.ceil(shown.length / PER_PAGE)));
	const rows = $derived(shown.slice(pageIndex * PER_PAGE, (pageIndex + 1) * PER_PAGE));
	const current = $derived(picked && shown.includes(picked) ? picked : rows[0]);

	const what = (d: Deviation) =>
		d.kind === 'mistake' ? 'Known mistake' : d.kind === 'unpunished' ? 'Not punished' : d.byMe ? 'You left the course' : 'Opponent left the course';

	function sentence(d: Deviation) {
		if (d.kind === 'mistake') return `You played ${d.san} at ${d.line}, a known mistake. ${d.best} was better.`;
		if (d.kind === 'unpunished') return `After your opponent’s ${d.after} at ${d.line}, you played ${d.san}. ${d.best} punishes it.`;
		const agrees = d.best === d.san ? ', the engine’s choice too' : `; the engine prefers ${d.best}`;
		return `${d.byMe ? 'You' : 'Your opponent'} played ${d.san} at ${d.line}${agrees}.`;
	}

	const arrows = (d: Deviation) => [
		...(d.bestUci && d.best !== d.san ? [{ uci: d.bestUci, colour: BEST }] : []),
		...(d.uci ? [{ uci: d.uci, colour: PLAYED }] : []),
	];

	function filter(update: () => void) {
		update();
		pageIndex = 0;
		picked = undefined;
	}

	async function pick(d: Deviation) {
		picked = d;
		await tick();
		detail?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
	}
</script>

{#snippet key(colour: string)}
	<svg class="key" viewBox="0 0 16 10" aria-hidden="true" style:fill={colour} style:stroke={colour}><line x1="1" y1="5" x2="10" y2="5" /><polygon points="15,5 9,1.5 9,8.5" /></svg>
{/snippet}

<div class="filters">
	<select bind:value={() => course, (v) => filter(() => (course = v))} aria-label="Opening">
		<option value="">All openings ({deviations.length})</option>
		{#each courses as c (c.id)}<option value={c.id}>{c.name} ({c.count})</option>{/each}
	</select>
	<div class="who" role="group" aria-label="Whose moves">
		{#each WHO as [value, label] (value)}
			<button aria-pressed={who === value} onclick={() => filter(() => (who = value))}>{label}</button>
		{/each}
	</div>
</div>

{#if shown.length}
	<div class="split">
		<div class="list">
			<table>
				<thead><tr><th>Opening</th><th>What happened</th><th>Moves</th><th class="num">Games</th><th class="num">Cost</th></tr></thead>
				<tbody>
					{#each rows as d (d.kind + d.course + d.from + d.san)}
						<tr class:on={d === current} onclick={() => pick(d)}>
							<td><button class="row" aria-pressed={d === current} onclick={(e) => { e.stopPropagation(); pick(d); }}>{d.name}</button><span class="muted small line">{d.line}</span></td>
							<td class:mine={d.byMe}>{what(d)}</td>
							<td class="moves"><span>{@render key(PLAYED)}{d.san}</span>{#if d.best !== d.san}<span>{@render key(BEST)}{d.best}</span>{/if}</td>
							<td class="num">{d.times}</td>
							<td class="num">{#if d.loss !== undefined}<span class={d.loss >= 100 ? 'bad' : 'muted'}>{(d.loss / 100).toFixed(1)}</span>{/if}</td>
						</tr>
					{/each}
				</tbody>
			</table>
			<div class="pager">
				<span class="muted">{pageIndex * PER_PAGE + 1}–{Math.min(shown.length, (pageIndex + 1) * PER_PAGE)} of {shown.length}</span>
				<button disabled={pageIndex === 0} onclick={() => pageIndex--}>Previous</button>
				<button disabled={pageIndex >= pages - 1} onclick={() => pageIndex++}>Next</button>
			</div>
		</div>
		{#if current}
			<figure bind:this={detail}>
				<MiniBoard fen={current.from} orientation={current.you} label={sentence(current)} arrows={arrows(current)} />
				<figcaption>
					<b>{current.name}</b>
					<span>{sentence(current)}</span>
					<span class="keys"><span>{@render key(PLAYED)}played</span><span>{@render key(BEST)}{current.kind === 'left' ? 'engine’s choice' : 'better'}</span></span>
					<a class="button" href="/o/{current.course}?at={encodeURIComponent(current.from)}">Study this position</a>
				</figcaption>
			</figure>
		{/if}
	</div>
	<p class="muted small">Cost is how many pawns the move gave up against the engine’s best, at depth 14.</p>
{:else}
	<p class="muted">None of your games went their own way here yet.</p>
{/if}

<style>
	.filters {
		display: flex;
		flex-wrap: wrap;
		gap: 10px 16px;
		align-items: center;
		margin-bottom: 12px;
	}
	select {
		font: inherit;
		color: var(--ink);
		background: rgb(27 52 55 / 0.9);
		border: 1px solid rgb(236 228 208 / 0.22);
		border-radius: 8px;
		padding: 4px 8px;
	}
	.who {
		display: flex;
		gap: 4px;
	}
	.who button {
		font-size: 14px;
		padding: 3px 10px;
	}
	.split {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 300px;
		gap: 20px;
		align-items: start;
	}
	@media (max-width: 760px) {
		.split {
			grid-template-columns: 1fr;
		}
	}
	.list {
		min-width: 0;
		overflow-x: auto;
	}
	tbody tr {
		cursor: pointer;
	}
	tbody tr:hover,
	tr.on {
		background: var(--hover);
	}
	td {
		vertical-align: middle;
	}
	.row {
		background: none;
		border: none;
		padding: 0;
		color: var(--ink);
		font: inherit;
		text-align: left;
	}
	.line {
		margin-left: 8px;
		white-space: nowrap;
	}
	.mine {
		color: var(--ink);
	}
	td:not(.mine):nth-child(2) {
		color: var(--muted);
	}
	.moves {
		white-space: nowrap;
	}
	.moves span + span {
		margin-left: 10px;
	}
	.num {
		text-align: right;
		font-variant-numeric: tabular-nums;
	}
	.small {
		font-size: 13px;
	}
	.pager {
		display: flex;
		gap: 8px;
		align-items: center;
		justify-content: flex-end;
		margin-top: 8px;
		font-size: 14px;
	}
	figure {
		margin: 0;
	}
	figcaption {
		display: flex;
		flex-direction: column;
		gap: 6px;
		margin-top: 8px;
		font-size: 14px;
		line-height: 1.4;
	}
	figcaption .button {
		align-self: flex-start;
	}
	.keys {
		display: flex;
		gap: 12px;
		font-size: 13px;
		color: var(--muted);
	}
	.key {
		width: 16px;
		height: 10px;
		margin-right: 4px;
		vertical-align: -0.05em;
	}
	.key line {
		stroke-width: 2.4;
	}
	.key polygon {
		stroke-width: 0.6;
		stroke-linejoin: round;
	}
</style>
