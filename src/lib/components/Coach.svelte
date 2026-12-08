<script lang="ts">
	import { onDestroy, untrack } from 'svelte';
	import Board from './Board.svelte';
	import { narrator } from '#lib/narrator.svelte.ts';
	import type { Show } from '#lib/server/slips.ts';
	import type { Beat } from '#lib/types.ts';

	type Spoken = Omit<Show, 'beats'> & { beats: (Beat & { clip: string })[] };

	let { query, orientation, onclose }: { query: string; orientation: 'white' | 'black'; onclose: () => void } = $props();
	const GAP = 350;
	const CATCH_UP = 350;

	let show = $state<Spoken>();
	let error = $state('');
	let index = $state(0);
	let line = $state<Beat['line']>('played');
	let step = $state(-1);
	let paused = $state(false);
	let done = $state(false);
	let audio: HTMLAudioElement | undefined;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let walking: ReturnType<typeof setInterval> | undefined;

	const beat = $derived(show?.beats[index]);
	const frame = $derived(show && step >= 0 ? show.lines[line][step] : undefined);
	const settled = $derived(!!beat && beat.line === line && beat.step === step);

	/** Puts the board on a beat's position, playing the moves in between when it moves forward. */
	function walk(to: Beat) {
		clearInterval(walking);
		if (to.line !== line) [line, step] = [to.line, -1];
		if (to.step <= step + 1) return void (step = to.step);
		step++;
		walking = setInterval(() => {
			if (++step >= to.step) clearInterval(walking);
		}, CATCH_UP);
	}

	function halt() {
		clearTimeout(timer);
		clearInterval(walking);
		audio?.pause();
		audio = undefined;
	}

	function play(i: number) {
		if (!show) return;
		halt();
		index = i;
		done = false;
		paused = false;
		const to = show.beats[i];
		const mine = new Audio(`/api/speech?clip=${to.clip}`);
		audio = mine;
		mine.onplaying = () => audio === mine && walk(to);
		mine.onended = () => {
			if (audio !== mine || !show) return;
			if (i + 1 < show.beats.length) timer = setTimeout(() => play(i + 1), GAP);
			else done = true;
		};
		mine.play().catch(() => (paused = true));
	}

	function toggle() {
		if (!audio || done) return;
		paused = !paused;
		if (paused) audio.pause();
		else audio.play();
	}

	function onkey(e: KeyboardEvent) {
		if (e.key === 'Escape') onclose();
		else if (e.key === ' ') toggle();
		else if (e.key === 'ArrowRight' && show) play(Math.min(show.beats.length - 1, index + 1));
		else if (e.key === 'ArrowLeft') play(Math.max(0, index - 1));
		if (e.key === ' ') e.preventDefault();
		e.stopPropagation();
	}

	narrator.stop();
	fetch(untrack(() => `/api/speech/show?${query}&voice=${narrator.voice}`))
		.then(async (res) => {
			if (!res.ok) throw new Error((await res.text()) || res.statusText);
			show = await res.json();
			if (show?.beats[0]) [line, step] = [show.beats[0].line, Math.min(show.beats[0].step, -1)];
			play(0);
		})
		.catch((e) => (error = (e as Error).message));

	onDestroy(halt);
</script>

<svelte:window onkeydowncapture={onkey} />

<div class="veil" role="presentation" onclick={(e) => e.target === e.currentTarget && onclose()}>
	<div class="panel" role="dialog" aria-modal="true" aria-label="The coach shows what happened">
		{#if error}
			<p class="bad">Could not prepare this: {error}</p>
			<div class="bar"><button onclick={onclose}>Close</button></div>
		{:else if !show || !beat}
			<p class="muted">Preparing the explanation…</p>
			<div class="bar"><button onclick={onclose}>Close</button></div>
		{:else}
			<div class="boardwrap">
				<Board position={frame?.position ?? show.start} lastMove={frame?.uci ?? show.last ?? undefined} {orientation} interactive={false}
					shapes={settled ? beat.shapes : []} />
			</div>
			{#if show.flagged}<p class="flag">A second check found a doubtful sentence in this explanation. Treat it with care.</p>{/if}
			<ol>
				{#each show.beats as b, i (i)}
					<li><button class:now={i === index} onclick={() => play(i)}>{b.say}</button></li>
				{/each}
			</ol>
			<div class="bar">
				{#if done}
					<button class="primary" onclick={() => play(0)}>Play again</button>
				{:else}
					<button class="primary" onclick={toggle}>{paused ? 'Resume' : 'Pause'}</button>
				{/if}
				<button onclick={onclose}>Close</button>
				<span class="muted small">Space pauses, ← → change line, Esc closes.</span>
			</div>
		{/if}
	</div>
</div>

<style>
	.veil {
		position: fixed;
		inset: 0;
		z-index: 20;
		background: rgb(0 0 0 / 0.55);
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 16px;
	}
	.panel {
		background: var(--panel);
		border: 1px solid var(--line);
		border-radius: 10px;
		padding: 16px;
		width: min(900px, 100%);
		max-height: 100%;
		overflow: auto;
		display: grid;
		grid-template-columns: minmax(260px, 460px) 1fr;
		gap: 0 18px;
		align-items: start;
	}
	.panel > .bar, .panel > p {
		grid-column: 1 / -1;
	}
	@media (max-width: 720px) {
		.panel {
			grid-template-columns: 1fr;
		}
	}
	ol {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	li {
		margin-bottom: 6px;
		color: var(--muted);
	}
	li button {
		border: none;
		background: none;
		padding: 0;
		text-align: left;
		color: var(--muted);
	}
	li button.now {
		color: var(--ink);
		font-weight: 600;
	}
	.small {
		font-size: 13px;
	}
</style>
