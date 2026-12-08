<script lang="ts">
	import { tick } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import OpeningMap from '#lib/components/OpeningMap.svelte';
	import type { AtlasNode } from '#lib/server/atlas.ts';
	import { heat, tallyText } from '#lib/heat.ts';
	import { MASTERY } from '#lib/types.ts';

	let { data } = $props();

	const flat = (nodes: AtlasNode[]): AtlasNode[] => nodes.flatMap((n) => [n, ...flat(n.children)]);
	let panel = $state<HTMLElement>();
	let chosen = $state(page.url.searchParams.get('opening') ?? undefined);
	const node = $derived(chosen ? flat(data.atlas).find((n) => n.opening?.id === chosen) : undefined);
	const percent = (share: number) => (share > 0 && share < 0.01 ? 'under 1%' : `${Math.floor(100 * share)}%`);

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

{#snippet bar(mastery: number[], total: number)}
	<div class="mastery">
		{#each mastery as count, rung}
			{#if rung > 0 && count}<div class="m{rung}" style:width="{(100 * count) / total}%" title="{MASTERY[rung]}: {count}"></div>{/if}
		{/each}
	</div>
{/snippet}

<h1>Openings</h1>

<div class="atlas">
	<div class="card map"><OpeningMap atlas={data.atlas} selected={chosen} onselect={select} /></div>
	<aside class="card" bind:this={panel}>
		{#if node?.opening}
			{@const o = node.opening}
			<div class="head">
				<span class="moves">{node.label}</span>
				<b>{o.name}</b>
				<button class="close" title="Back to the key" aria-label="Close" onclick={() => select()}>×</button>
			</div>
			{#if o.built}
				<p class="muted small">{o.moves} moves · {o.levels} levels{o.explained < o.moves ? ` · ${o.explained} explained` : ''} · <a href="/review?opening={o.id}">Review</a></p>
				<a class="button primary explore" href="/o/{o.id}">Explore</a>
				{#each o.sides as s (s.side)}
					{@const as = s.side === 'white' ? 'White' : 'Black'}
					{@const spar = data.spar[o.id]?.[s.side]}
					<section class="side">
						<div class="row">
							<span class="who">As {as}</span>
							<a class="button" href="/o/{o.id}/learn?side={s.side}">Learn</a>
							<a class="button" href="/o/{o.id}/spar?side={s.side}">Spar</a>
						</div>
						{@render bar(s.mastery, s.total)}
						<div class="small" title="Of the club games that reach the {o.name}, the share in which you can recall a sound move as {as} at every turn, to the end of the course and on into any opening it leads to. A move counts once it's Recalled or better.">
							Ready for <b>{percent(s.ready)}</b> <span class="muted">of club games that reach it</span>
						</div>
						<div class="row small">
							{#if s.played}
								<span class="played" style:background={heat(s.played)} title="Your games as {as} that reached this opening">{tallyText(s.played)}</span>
							{:else}
								<span class="none" title="None of your games as {as} reached this opening">no games</span>
							{/if}
							<span class:none={!spar} title={spar ? `${spar.completed} of your ${spar.games} Spar games as ${as} reached the end of a course line without leaving the course` : undefined}>
								{spar ? `${Math.round((100 * spar.completed) / spar.games)}% of ${spar.games} ${spar.games === 1 ? 'spar' : 'spars'}` : 'no spars'}</span>
							<span class="muted count" title="You have at least seen {s.total - s.mastery[0]} of the {s.total} moves to learn as {as}: every sound move for that side, plus the move that punishes each of the other side's mistakes. A move learned in one opening counts in every opening that contains it.">{s.total - s.mastery[0]} of {s.total}</span>
						</div>
					</section>
				{/each}
			{:else}
				<p class="muted">Not built yet.</p>
			{/if}
		{:else}
			<p class="muted">Each circle is an opening, placed after the moves it shares with its neighbours. Bigger means more moves to learn. The ring shows how much you know; the middle is green or red by how your games in it went.</p>
			<p class="muted">Select one to see your progress in it as White and as Black.</p>
		{/if}
		<div class="legend small">
			{#each MASTERY as name, rung}<span><i class="dot m{rung}"></i>{name}</span>{/each}
		</div>
	</aside>
</div>

<style>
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
	.head {
		display: flex;
		gap: 10px;
		align-items: baseline;
	}
	.moves {
		font-variant-numeric: tabular-nums;
		color: var(--muted);
		font-weight: 600;
	}
	.close {
		margin-left: auto;
		background: none;
		border: none;
		padding: 0 4px;
		color: var(--muted);
		cursor: pointer;
		font: inherit;
		font-size: 20px;
		line-height: 1;
	}
	.close:hover {
		color: var(--ink);
	}
	.small {
		font-size: 13px;
	}
	.explore {
		display: block;
		text-align: center;
		margin-bottom: 12px;
	}
	.side {
		border-top: 1px solid var(--line);
		padding: 8px 0 10px;
		display: grid;
		gap: 6px;
	}
	.row {
		display: flex;
		gap: 10px;
		align-items: center;
		justify-content: space-between;
	}
	.who {
		flex: 1;
	}
	.side .button {
		padding: 2px 12px;
	}
	.count {
		margin-left: auto;
	}
	[title]:not(button) {
		cursor: help;
	}
	.played {
		border-radius: 4px;
		padding: 1px 6px;
	}
	.none {
		color: var(--muted);
		opacity: 0.6;
	}
	.legend {
		border-top: 1px solid var(--line);
		padding-top: 10px;
	}
</style>
