<script lang="ts">
	import { tick } from 'svelte';
	import { goto, invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import CampaignMap, { type MapState } from '#lib/components/CampaignMap.svelte';
	import WorldTree from '#lib/components/WorldTree.svelte';
	import type { Side } from '#lib/campaign.ts';
	import { fightLink } from '#lib/guardians.ts';
	import { post } from '#lib/line.ts';
	import { growing, stageOf } from '#lib/next-step.ts';
	import type { GuardianView, LineView, NextStep, Place, Tending, WorldTreeView } from '#lib/server/campaign.ts';

	let { data } = $props();

	let chosen = $state(page.url.searchParams.get('opening') ?? undefined);
	let trees = $state<Record<string, WorldTreeView>>({});
	let panel = $state<HTMLElement>();
	let start = $derived(data.suggested ?? 'italian');

	const you = $derived(data.side === 'white' ? 'White' : 'Black');
	const realm = $derived(data.side === 'white' ? 'The Sea' : 'The Forest');
	const selected = $derived(chosen ? data.openings[chosen] : undefined);
	const treeKey = $derived(`${data.side}:${chosen}`);
	const mapStates = $derived(
		Object.fromEntries(Object.values(data.openings).map((o): [string, MapState] => [o.id, { found: o.found, ready: o.ready, next: o.next, bloom: o.bloom, guardian: o.awake[0], wilting: o.tending?.lines ?? 0 }])),
	);

	$effect(() => {
		const [key, id, side] = [treeKey, chosen, data.side];
		if (!id || trees[key]) return;
		fetch(`/campaign/tree/${id}?side=${side}`).then((r) => r.json()).then((t: WorldTreeView) => (trees[key] = t));
	});

	const now = $derived(data.steps.now);
	const LOOP = [
		{ key: 'learn', text: 'Learn a line' },
		{ key: 'drill', text: 'Drill it until every answer is right' },
		{ key: 'tend', text: 'Tend the lines that wilt' },
		{ key: 'fight', text: 'Beat the guardians' },
	];
	const loopAt = $derived(now.kind === 'line' ? (now.line.fresh ? 'learn' : 'drill') : now.kind);

	const share = (weight: number) =>
		weight >= 0.01 ? `${Math.round(100 * weight)}%` : weight > 0 ? `1 in ${Math.round(1 / weight).toLocaleString()}` : 'hardly any';

	function setSide(side: Side) {
		const url = new URL(page.url.href);
		url.searchParams.set('side', side);
		goto(url, { replace: true, reset: false });
	}

	async function begin() {
		await post('/api/campaign', { action: 'start', side: data.side, opening: start });
		await invalidateAll();
	}

	async function select(id?: string) {
		chosen = id === chosen ? undefined : id;
		const url = new URL(page.url.href);
		if (chosen) url.searchParams.set('opening', chosen);
		else url.searchParams.delete('opening');
		goto(url, { shallow: true, replace: true, state: {} });
		await tick();
		panel?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
	}
</script>

{#snippet chip(g: GuardianView, id: string)}
	{#if g.state === 'awake'}
		<a class="chip awake" href={fightLink(id, data.side, g.key)} title="{g.name} is awake: fight it"><img src={g.portrait} alt={g.name} /></a>
	{:else}
		<span class="chip {g.state}" title="{g.name}: {g.state === 'beaten' ? 'beaten' : 'asleep'}"><img src={g.portrait} alt={g.name} /></span>
	{/if}
{/snippet}

{#snippet foe(g: GuardianView, id: string, note: string, primary = true)}
	<div class="foe">
		<img src={g.portrait} alt="" />
		<div><b>{g.name}</b><span class="muted small">{note}</span></div>
	</div>
	<div class="bar"><a class="button" class:primary href={fightLink(id, data.side, g.key)}>Fight it</a></div>
{/snippet}

{#snippet tend(t: Tending, where: boolean, primary = true)}
	{@const more = t.openings.length - 3}
	<div class="row wilt">
		<b>{t.lines} {t.lines === 1 ? 'line is' : 'lines are'} wilting</b>
		<div class="muted small">
			{#if where}in {#each t.openings.slice(0, 3) as id, i (id)}{i ? (i === t.openings.length - 1 ? ' and ' : ', ') : ''}<button class="name" onclick={() => select(id)}>{data.openings[id].name}</button>{/each}{more > 0 ? ` and ${more} more` : ''} · {/if}{t.moves}
			{t.moves === 1 ? 'move' : 'moves'} due for review
		</div>
		<div class="bar"><a class="button" class:primary href={t.href}>Tend {t.lines === 1 ? 'it' : 'them'}</a></div>
	</div>
{/snippet}

{#snippet links(line: LineView, primary = true)}
	<div class="stage" class:learned={!line.fresh}>{stageOf(line)}</div>
	<div class="bar">
		{#if line.fresh}
			<a class="button" class:primary href={line.learn}>Learn it</a>
		{:else}
			<a class="button" class:primary href={line.drill}>Drill it</a>
			<a class="button" href={line.learn}>Look again</a>
		{/if}
	</div>
{/snippet}

{#snippet step(s: NextStep, primary: boolean)}
	{#if s.kind === 'tend'}
		{@render tend(s.tending, true, primary)}
	{:else if s.kind === 'line'}
		<div class="row">
			{@render placed(s.place, `${share(s.line.weight)} of its games`)}
			<div class="muted small">{growing(s.place)}</div>
			<div class="line">{s.line.text}</div>
			{@render links(s.line, primary)}
		</div>
	{:else if s.kind === 'fight'}
		<div class="row">
			{@render placed(s.place, s.place.level === null ? 'its boss' : '')}
			{@render foe(s.guardian, s.place.opening, s.place.level === null ? 'The boss is awake' : `Awake in level ${s.place.level}`, primary)}
		</div>
	{:else}
		<p class="muted small">Every line is grown. The campaign is done.</p>
	{/if}
{/snippet}

{#snippet placed(p: Place, note: string)}
	<div><button class="name" onclick={() => select(p.opening)}>{p.name}</button><span class="muted small">{p.level === null ? '' : ` · level ${p.level}`}{note ? ` · ${note}` : ''}</span></div>
{/snippet}

<h1>Campaign</h1>
<ol class="loop" aria-label="How the campaign goes">
	{#each LOOP as l, i (l.key)}<li class:on={data.start && loopAt === l.key}><b>{i + 1}</b>{l.text}</li>{/each}
</ol>
<details class="muted lede">
	<summary>How the campaign works</summary>
	One path through the openings, one line at a time: the next line is always the most common one you can't play yet. A line is grown when you drill it
	with every question right first time. When every line in a level is grown, its guardians wake. Each one plays one of the course's mistakes on purpose,
	and you beat it by punishing it in a Spar game. Grow a level's lines and beat its guardians to clear it. Once you've cleared an opening's second level,
	the path moves on to the openings near it, and each comes out of the fog when the path reaches it. A grown line wilts when one of its moves is due for
	review, and you tend it by reviewing them.
</details>

<div class="realms" role="group" aria-label="Realm">
	<button aria-pressed={data.side === 'white'} onclick={() => setSide('white')}><img src="/theme/opponents/sea-11.webp" alt="" />The Sea · you play White</button>
	<button aria-pressed={data.side === 'black'} onclick={() => setSide('black')}><img src="/theme/opponents/forest-11.webp" alt="" />The Forest · you play Black</button>
</div>

<div class="atlas">
	<div class="card map">
		{#if selected}
			{#if trees[treeKey]}
				<WorldTree tree={trees[treeKey]} />
			{:else}
				<p class="muted loading">Growing the tree…</p>
			{/if}
		{:else}
			<CampaignMap atlas={data.atlas} states={mapStates} selected={chosen} onselect={select} />
		{/if}
	</div>

	<aside class="card" bind:this={panel}>
		{#if selected}
			<div class="head">
				<h2>{selected.name}</h2>
				<button class="close" title="Back to the map" aria-label="Back to the map" onclick={() => select()}>×</button>
			</div>
			<p class="muted small">{selected.trunk}</p>
			{#if !selected.found}
				<p class="muted">Still in the fog. It comes out when the campaign reaches it, or when you grow one of its lines.</p>
			{:else}
				<div class="ready">
					<b>Ready for {Math.round(100 * selected.ready)}%</b> <span class="muted">of club games that reach it</span>
					<div class="meter"><div style:width="{100 * selected.ready}%"></div></div>
					<span class="muted small">{selected.grown} of {selected.lines} lines grown{selected.tending ? `, ${selected.tending.lines} wilting` : ''}</span>
				</div>
				<ol class="ladder">
					{#each selected.levels as level (level.level)}
						{@const beaten = level.guardians.filter((g) => g.state === 'beaten').length}
						<li class={level.state}>
							<div class="rung">
								<b>Level {level.level}</b>
								<span class="small">
									{#if level.state === 'cleared'}Cleared
									{:else if level.state === 'locked'}Locked
									{:else if level.grown < level.lines}{level.grown} of {level.lines} lines grown
									{:else}{beaten} of {level.guardians.length} {level.guardians.length === 1 ? 'guardian' : 'guardians'} beaten{/if}
								</span>
							</div>
							{#if level.guardians.length}
								<div class="chips">{#each level.guardians as g (g.key)}{@render chip(g, selected.id)}{/each}</div>
							{/if}
						</li>
					{/each}
					{#if selected.boss}
						<li class="boss {selected.boss.state}">
							<div class="rung">
								{@render chip(selected.boss, selected.id)}
								<span><b>{selected.boss.name}</b><br /><span class="small muted">
									{selected.boss.state === 'beaten' ? 'Beaten' : selected.boss.state === 'awake' ? 'The boss is awake' : 'The boss wakes once every level is cleared'}
								</span></span>
							</div>
						</li>
					{/if}
				</ol>
				{@const drillFirst = !!selected.line && !selected.line.fresh && !selected.bloom}
				{#if selected.tending && !drillFirst}
					<div class="next">
						<span class="muted small">Tend first</span>
						{@render tend(selected.tending, false)}
					</div>
				{/if}
				{#if selected.bloom}
					<p class="next"><b>In bloom.</b> <span class="muted">Every line is grown and every guardian beaten.</span></p>
				{:else if selected.line}
					<div class="next">
						<span class="muted small">{selected.next ? 'Next in the campaign' : 'Next in this opening'}: level {selected.line.level}, {share(selected.line.weight)} of its games</span>
						<div class="line">{selected.line.text}</div>
						{@render links(selected.line, drillFirst || !selected.tending)}
					</div>
					{#if selected.tending && drillFirst}
						<div class="next">
							<span class="muted small">Then</span>
							{@render tend(selected.tending, false, false)}
						</div>
					{/if}
				{:else if selected.awake.length}
					{@const g = selected.awake[0]}
					<div class="next">
						<span class="muted small">{selected.next ? 'Next in the campaign' : 'Next in this opening'}</span>
						{@render foe(g, selected.id, g.level === null ? 'The boss is awake' : `Awake in level ${g.level}`)}
					</div>
				{/if}
			{/if}
			<div class="legend small">
				<span><i class="swatch grown"></i>Grown</span>
				<span title="A grown line with a move due for review"><i class="swatch wilting"></i>Wilting</span>
				<span title="A grown line through one of the opponent's mistakes"><i class="swatch thorn"></i>Thorn</span>
				<span><i class="swatch next"></i>Next</span>
				<span title="In the level you've reached, not grown yet"><i class="swatch bud"></i>Bud</span>
				<span><i class="swatch fog"></i>In the fog</span>
			</div>
		{:else if !data.start}
			<h2>Where to start in {realm.toLowerCase()}?</h2>
			<p class="small">
				Of the openings you choose as {you}, club players reach the {data.openings[data.suggested ?? start]?.name} most.
				The campaign starts where you choose and grows outwards.
			</p>
			<div class="bar">
				<select bind:value={start} aria-label="Starting opening">
					{#each Object.values(data.openings) as o (o.id)}<option value={o.id}>{o.name}</option>{/each}
				</select>
				<button class="primary" onclick={begin}>Start here</button>
			</div>
		{:else}
			<h2>{realm}</h2>
			<div class="stats">
				<div><b>{data.totals.grown}<small> of {data.totals.lines.toLocaleString()}</small></b><span>lines grown</span></div>
				<div><b>{data.totals.found}<small> of {data.totals.openings}</small></b><span>openings found</span></div>
				<div><b>{data.totals.cleared}</b><span>levels cleared</span></div>
				<div><b>{data.totals.beaten}</b><span>guardians beaten</span></div>
			</div>
			<h3>Next</h3>
			{@render step(now, true)}
			{#if data.steps.then}
				<h3>Then</h3>
				{@render step(data.steps.then, false)}
			{/if}
		{/if}
	</aside>
</div>

<style>
	.lede {
		max-width: 75ch;
		margin: 0 0 14px;
	}
	.lede summary {
		cursor: pointer;
		width: fit-content;
	}
	.loop {
		list-style: none;
		padding: 0;
		margin: 0 0 8px;
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}
	.loop li {
		display: flex;
		align-items: center;
		gap: 6px;
		padding: 3px 12px 3px 4px;
		border-radius: 999px;
		border: 1px solid var(--line);
		color: var(--muted);
		font-size: 14px;
	}
	.loop li b {
		display: grid;
		place-items: center;
		width: 20px;
		height: 20px;
		border-radius: 50%;
		background: var(--m0);
		font-size: 12px;
	}
	.loop li.on {
		color: var(--ink);
		border-color: var(--main);
		background: rgb(124 195 95 / 0.12);
	}
	.loop li.on b {
		background: var(--main);
		color: var(--bg);
	}
	.stage {
		font-size: 13px;
		margin-top: 6px;
		color: var(--main);
	}
	.stage.learned {
		color: var(--ink);
	}
	.realms {
		display: flex;
		gap: 6px;
		flex-wrap: wrap;
		margin-bottom: 14px;
	}
	.realms button {
		display: flex;
		gap: 8px;
		align-items: center;
		padding: 3px 12px 3px 4px;
	}
	.realms img {
		width: 28px;
		height: 28px;
		border-radius: 50%;
	}
	.atlas {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 320px;
		gap: 14px;
		align-items: start;
	}
	@media (max-width: 900px) {
		.atlas {
			grid-template-columns: 1fr;
		}
	}
	.map {
		padding: 0;
		overflow: hidden;
	}
	.loading {
		padding: 40px;
		text-align: center;
	}
	.head {
		display: flex;
		align-items: baseline;
		gap: 10px;
	}
	.head h2 {
		margin: 0;
	}
	.close {
		margin-left: auto;
		background: none;
		border: none;
		padding: 0 4px;
		color: var(--muted);
		font-size: 20px;
		line-height: 1;
	}
	.close:hover {
		color: var(--ink);
	}
	.small {
		font-size: 13px;
	}
	h3 {
		font: 700 13px var(--label);
		letter-spacing: 0.06em;
		text-transform: lowercase;
		color: var(--muted);
		margin: 14px 0 6px;
	}
	.stats {
		display: grid;
		grid-template-columns: repeat(2, 1fr);
		gap: 8px;
		text-align: center;
	}
	.stats div {
		display: grid;
		background: rgb(5 11 13 / 0.5);
		border-radius: 8px;
		padding: 6px 4px;
	}
	.stats b {
		font-size: 22px;
		font-variant-numeric: tabular-nums;
	}
	.stats small,
	.stats span {
		font-size: 12px;
		color: var(--muted);
	}
	.row {
		background: rgb(5 11 13 / 0.5);
		border: 1px solid rgb(124 195 95 / 0.45);
		border-radius: 8px;
		padding: 8px 10px;
		margin-bottom: 8px;
	}
	.row .bar {
		margin-top: 6px;
	}
	.name {
		background: none;
		border: none;
		padding: 0;
		font-weight: 700;
	}
	.name:hover {
		text-decoration: underline;
	}
	.line {
		font-variant-numeric: tabular-nums;
		font-size: 13px;
	}
	.ready {
		margin: 10px 0;
	}
	.meter {
		height: 10px;
		border-radius: 5px;
		background: var(--m0);
		overflow: hidden;
		margin: 4px 0;
	}
	.meter div {
		height: 100%;
		background: var(--m3);
	}
	.ladder {
		list-style: none;
		padding: 0;
		margin: 8px 0;
		display: grid;
		gap: 4px;
		max-height: 330px;
		overflow-y: auto;
	}
	.ladder li {
		display: grid;
		gap: 4px;
		padding: 4px 8px;
		border-radius: 8px;
		border-left: 3px solid var(--m0);
	}
	.rung {
		display: flex;
		gap: 10px;
		align-items: center;
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 3px;
	}
	.chip {
		display: block;
		width: 24px;
		height: 24px;
		border-radius: 50%;
		overflow: hidden;
		border: 1.5px solid rgb(236 228 208 / 0.25);
	}
	.chip img {
		width: 100%;
		height: 100%;
		display: block;
	}
	.chip.asleep img {
		filter: grayscale(1) brightness(0.45);
	}
	.chip.beaten {
		border-color: var(--m3);
	}
	.chip.awake {
		border-color: var(--m5);
		box-shadow: 0 0 6px var(--m5);
	}
	.boss .chip {
		width: 36px;
		height: 36px;
	}
	.ladder .boss.beaten {
		border-left-color: var(--m5);
	}
	.foe {
		display: flex;
		gap: 10px;
		align-items: center;
		margin: 6px 0;
	}
	.foe img {
		width: 44px;
		height: 44px;
		border-radius: 50%;
		border: 2px solid var(--m5);
	}
	.foe div {
		display: grid;
	}
	.ladder .cleared {
		border-left-color: var(--m3);
	}
	.ladder .open {
		background: rgb(124 195 95 / 0.1);
		border-left-color: var(--main);
	}
	.ladder .locked {
		opacity: 0.45;
	}
	.next {
		border-top: 1px solid var(--line);
		padding-top: 10px;
		display: grid;
		gap: 6px;
	}
	.legend {
		border-top: 1px solid var(--line);
		padding-top: 10px;
		margin-top: 10px;
		display: flex;
		flex-wrap: wrap;
		gap: 4px 12px;
	}
	.swatch {
		width: 14px;
		height: 4px;
		border-radius: 2px;
		display: inline-block;
		margin-right: 5px;
		vertical-align: middle;
	}
	.swatch.grown {
		background: #a37a4c;
	}
	.swatch.wilting {
		background: var(--wilt);
	}
	.row.wilt {
		border-color: var(--wilt);
	}
	.swatch.thorn {
		background: var(--blunder);
	}
	.swatch.next {
		background: var(--main);
		box-shadow: 0 0 4px var(--main);
	}
	.swatch.bud {
		background: repeating-linear-gradient(90deg, rgb(124 195 95 / 0.6) 0 2px, transparent 2px 4px);
	}
	.swatch.fog {
		background: rgb(236 228 208 / 0.2);
	}
</style>
