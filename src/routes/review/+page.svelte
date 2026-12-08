<script lang="ts">
	import { invalidate } from '$app/navigation';
	import { isError } from '#lib/types.ts';
	import Board from '#lib/components/Board.svelte';
	import CampaignHead from '#lib/components/CampaignHead.svelte';
	import CampaignNext from '#lib/components/CampaignNext.svelte';
	import Explanation from '#lib/components/Explanation.svelte';
	import OverlayToggles from '#lib/components/OverlayToggles.svelte';
	import { findMove, lineText, post, stepsTo } from '#lib/line.ts';
	import { studyOverlays as overlays } from '#lib/overlays.svelte.ts';

	let { data } = $props();
	let index = $state(0);
	let result = $state<{ rating: 1 | 2 | 3; text: string } | undefined>();
	let score = $state({ right: 0, wrong: 0 });

	const cards = $derived(data.cards.filter((c) => data.trees[c.opening] && findMove(data.trees[c.opening], c.from, c.uci)));
	const card = $derived(cards[index]);
	const tree = $derived(card ? data.trees[card.opening] : undefined);
	const move = $derived(card && tree ? findMove(tree, card.from, card.uci) : undefined);
	const steps = $derived(card && tree ? stepsTo(tree, card.from) : []);
	const shown = $derived(result && move && card ? [...steps, { from: card.from, move }] : steps);
	const position = $derived(tree ? tree.positions[shown.length ? shown[shown.length - 1].move.to : tree.root] : undefined);
	const blunder = $derived([...steps].reverse().find((s) => isError(s.move.kind)));

	async function onmove(uci: string) {
		if (!card || !tree || !move || result) return;
		const played = findMove(tree, card.from, uci);
		if (played?.uci === move.uci) result = { rating: 3, text: 'Correct.' };
		else if (played && ['main', 'variant', 'trunk'].includes(played.kind)) result = { rating: 2, text: `${played.san} is playable, but the move to remember here is ${move.san}.` };
		else if (isError(played?.kind)) result = { rating: 1, text: `${played.san} is a known mistake here. ${played.explanation?.punish ?? ''} The move is ${move.san}.` };
		else result = { rating: 1, text: `The move is ${move.san}.` };
		if (result.rating === 3) score.right++;
		else score.wrong++;
		await post('/api/progress', { action: 'review', mode: 'review', rating: result.rating, key: card });
		invalidate('app:due');
	}

	function next() {
		result = undefined;
		index++;
	}
</script>

{#if data.tend}
	<CampaignHead side={data.tend} place={data.place ?? undefined} title="Tend your wilting lines" />
{:else}
	<h1>Review</h1>
{/if}
{#if !cards.length && data.tend}
	<div class="card">
		<p>Nothing to tend: none of your grown lines has a move due.</p>
		<div class="bar"><CampaignNext side={data.tend} /></div>
	</div>
{:else if !cards.length}
	<div class="card">
		<p>Nothing is due right now. Moves become due after you learn them.</p>
		<div class="bar"><a class="button" href="/review?all{data.opening ? `&opening=${data.opening}` : ''}">Practise everything anyway</a><a class="button primary" href="/">Openings</a></div>
	</div>
{:else if !card || !tree || !position || !move}
	<div class="card">
		<h2>Done</h2>
		<p>{score.right} right first time, {score.wrong} to revisit. Missed moves will come back sooner.</p>
		<div class="bar">{#if data.tend}<CampaignNext side={data.tend} />{:else}<a class="button primary" href="/">Openings</a>{/if}</div>
	</div>
{:else}
	<div class="split">
		<section>
			<div class="boardwrap">
				<Board {position} lastMove={shown.at(-1)?.move.uci} orientation={move.by} interactive={!result} {onmove} {overlays} />
			</div>
			<div class="bar"><OverlayToggles {overlays} /></div>
		</section>
		<section>
			<div class="line">{tree.opening.name} · card {index + 1} of {cards.length}{data.all ? ' · practice' : data.tend ? ' · tending' : ''}</div>
			<div class="line">{lineText(steps)}</div>
			{#if !result}
				<div class="card">
					<h2>{move.by === 'white' ? 'White' : 'Black'} to play</h2>
					<p>{move.kind === 'punish' ? `Your opponent has just blundered with ${blunder?.move.san ?? 'the last move'}. Punish it.` : 'Play the move you learned for this position.'}</p>
					<div class="bar"><button onclick={() => onmove('none')}>I don’t know</button></div>
				</div>
			{:else}
				<p class={result.rating === 3 ? 'good' : 'bad'}>{result.text}</p>
				<Explanation {move} {tree} punishText={blunder?.move.explanation?.punish} />
				<div class="bar"><button class="primary" onclick={next}>Next →</button></div>
			{/if}
		</section>
	</div>
{/if}
