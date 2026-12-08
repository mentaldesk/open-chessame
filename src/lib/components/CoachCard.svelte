<script lang="ts">
	import { page } from '$app/state';
	import AiNeeded from './AiNeeded.svelte';
	import Coach from './Coach.svelte';
	import { type Coach as Session, type Remark, STEP_NAME } from '../coach.svelte.ts';
	import { COACH_LEVELS } from '../coaching.ts';

	interface Props {
		coach: Session;
		orientation: 'white' | 'black';
		onlevel: (level: number) => void;
		/** Takes back the player's move a remark is about; absent while that can't be done. */
		ontakeback?: (remark: Remark) => void;
	}
	let { coach, orientation, onlevel, ontakeback }: Props = $props();
	let showing = $state(false);

	const level = $derived(COACH_LEVELS.find((l) => l.level === coach.level));
	const NEXT = { hint: 'Help gives a hint first.', idea: 'Press Help again for the idea.', move: 'Press Help again for the move.' };
	const explained = $derived(coach.given >= 3 ? coach.note?.point : '');
</script>

{#if showing && coach.show}<Coach query={coach.show} {orientation} onclose={() => (showing = false)} />{/if}

<div class="card coach">
	<h2>
		<img class="sage" src="/theme/coach.webp" alt="" />
		Coach
		<select value={coach.level} onchange={(e) => onlevel(Number(e.currentTarget.value))} aria-label="Coaching level">
			{#each COACH_LEVELS as l (l.level)}<option value={l.level}>{l.name}</option>{/each}
		</select>
	</h2>
	{#if coach.level === 0}
		<p class="muted small">{level?.says}</p>
	{:else}
		{#each coach.remarks as r, i (r.key)}
			<p class="remark {r.kind}" class:old={i < coach.remarks.length - 1}>
				{r.text}
				{#if r.mine && r.key === coach.latestMine && ontakeback}<button class="small" onclick={() => ontakeback(r)}>Take it back</button>{/if}
			</p>
		{/each}
		{#if coach.offerText}
			<div class="offer">
				<p>{coach.offerText}</p>
				<div class="bar">
					<button class="primary" onclick={() => coach.accept()}>Yes, please</button>
					<button onclick={() => coach.decline()}>No thanks</button>
				</div>
			</div>
		{/if}
		{#each coach.said as s (s.step)}
			{#if s.step === 'idea' && !page.data.ai}<AiNeeded what="Putting the idea into words" />
			{:else}<p><b>{STEP_NAME[s.step]}:</b> {s.text}</p>{/if}
		{/each}
		{#if explained}<p>{explained}</p>{/if}
		{#if coach.given >= 3 && !coach.note && page.data.ai}<p class="muted small">Writing up why…</p>{/if}
		{#if coach.note?.flagged && coach.given >= 2}<p class="flag">A second check found a doubtful sentence here. Treat it with care.</p>{/if}
		{#if coach.error}<p class="bad">{coach.error}</p>{/if}
		{#if coach.turn}
			<div class="bar">
				{#if coach.next && !coach.offerText}
					<button onclick={() => coach.help()} disabled={coach.waiting}>{coach.waiting ? 'Thinking…' : 'Help'}</button>
					{#if !coach.waiting}<span class="muted small">{NEXT[coach.next]}</span>{/if}
				{/if}
				{#if coach.show && page.data.speech}<button class="primary" onclick={() => (showing = true)}>Show me</button>{/if}
			</div>
			{#if coach.given}
				<p class="muted small">{coach.given === 1 ? 'After a hint this move can still count as Sparred, but not as Proven.' : "After the idea or the move, this move doesn't count towards Sparred or Proven."}</p>
			{/if}
		{:else if !coach.said.length && !coach.remarks.length}
			<p class="muted small">{level?.says}</p>
		{/if}
	{/if}
</div>

<style>
	p > b:first-child {
		color: var(--m5);
	}
	.coach h2 select {
		margin-left: auto;
		font: inherit;
		font-size: 13px;
		font-weight: 400;
		color: var(--ink);
		background: var(--bg);
		border: 1px solid var(--line);
		border-radius: 6px;
		padding: 2px 6px;
	}
	.small {
		font-size: 13px;
	}
	button.small {
		margin-left: 6px;
		padding: 1px 8px;
	}
	.remark {
		border-left: 3px solid var(--line);
		padding-left: 9px;
	}
	.remark.blunder {
		border-color: var(--blunder);
	}
	.remark.mistake {
		border-color: var(--mistake);
	}
	.remark.advice {
		border-color: var(--main);
	}
	.remark.warning {
		border-color: var(--blunder);
		font-weight: 600;
	}
	.remark.course {
		border-color: var(--trunk);
	}
	.remark.comment {
		border-color: var(--variant);
	}
	.remark.old {
		color: var(--muted);
	}
	.offer {
		background: var(--hover);
		border-radius: 6px;
		padding: 9px 11px;
		margin-bottom: 9px;
	}
	.offer .bar {
		margin-top: 0;
	}
</style>
