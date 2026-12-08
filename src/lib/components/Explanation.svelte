<script lang="ts">
	import { page } from '$app/state';
	import Coach from './Coach.svelte';
	import { numbered } from '../line.ts';
	import { narrator } from '../narrator.svelte.ts';
	import { type Tree, type TreeMove, isError } from '../types.ts';

	let { move, punishText, narrate = false, tree }: { move: TreeMove; punishText?: string; narrate?: boolean; tree?: Tree } = $props();
	const course = $derived((tree ?? page.data.tree) as Tree | undefined);
	const e = $derived(move.explanation);
	const opening = $derived(course?.opening.id);
	const can = $derived(!!page.data.speech && move.narrated && !!opening);
	const key = $derived(`lesson:${move.from}:${move.uci}`);
	const query = $derived(`opening=${opening}&from=${encodeURIComponent(move.from)}&uci=${move.uci}`);
	let showing = $state(false);

	$effect(() => {
		if (!narrate || !can || !narrator.on) return;
		const [k, q] = [key, query];
		const timer = setTimeout(() => narrator.say(k, q), 700);
		return () => {
			clearTimeout(timer);
			narrator.stop();
		};
	});
</script>

{#if showing}<Coach {query} orientation={course?.side ?? 'white'} onclose={() => (showing = false)} />{/if}

<div class="card frame">
	<img class="sage" src="/theme/coach.webp" alt="" />
	<h2>
		{numbered(move)}
		<span class="tag {move.kind}">{move.kind === 'punish' ? 'punishment' : move.kind}</span>
		{#if move.share !== null}<span class="muted">{Math.round(move.share * 100)}% of club games</span>{/if}
		{#if can}<button class="show" onclick={() => (showing = true)}>Show me</button>{/if}
	</h2>
	{#if move.kind === 'punish'}
		<p>{punishText ?? 'This is the engine’s punishment of the mistake.'}</p>
	{:else if !e}
		<p class="muted">No explanation has been generated for this move yet.</p>
	{:else}
		{#if move.flagged}
			<p class="flag">The automatic fact-check flagged this explanation. Treat it with care.</p>
		{/if}
		<p><b>{isError(move.kind) ? 'Why it is tempting' : 'Idea'}:</b> {e.idea}</p>
		{#if e.gives_up}<p><b>Gives up:</b> {e.gives_up}</p>{/if}
		{#if e.punish}<p><b>Punished by:</b> {e.punish}</p>{/if}
		<p><b>Other side:</b> {e.opponent_view}</p>
	{/if}
</div>

<style>
	p > b:first-child {
		color: var(--m5);
	}
	.show {
		margin-left: auto;
		font-size: 13px;
		font-weight: 400;
		padding: 3px 10px;
	}
</style>
