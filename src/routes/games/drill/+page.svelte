<script lang="ts">
	import { untrack } from 'svelte';
	import Board from '#lib/components/Board.svelte';
	import OverlayToggles from '#lib/components/OverlayToggles.svelte';
	import { post } from '#lib/line.ts';
	import { playUci } from '#lib/play-on.ts';
	import { studyOverlays as overlays } from '#lib/overlays.svelte.ts';
	import type { Attempt } from '#lib/server/slips.ts';

	let { data } = $props();
	let index = $state(untrack(() => data.first));
	let result = $state<Attempt | undefined>();
	let tried = $state('');
	let busy = $state(false);
	let error = $state('');
	let done = $state<Record<string, boolean>>({});

	const drill = $derived(data.drills[index]);
	const key = (d: { game: string; ply: number }) => `${d.game}:${d.ply}`;
	const left = $derived(data.drills.filter((d) => d.due && !done[key(d)]).length);
	const good = $derived(result?.ok ? playUci(drill.position.fen, tried) : undefined);
	const moveNo = $derived(drill ? `${Math.ceil(drill.ply / 2)}${drill.ply % 2 ? '.' : '...'}` : '');

	async function onmove(uci: string) {
		if (busy || result?.ok) return;
		busy = true;
		error = '';
		tried = uci;
		try {
			result = await post<Attempt>('/api/analyse', { action: 'attempt', game: drill.game, ply: drill.ply, uci });
			if (result.ok) done[key(drill)] = true;
		} catch (e) {
			error = (e as Error).message;
		}
		busy = false;
	}

	function next() {
		const order = [...data.drills.keys()].map((i) => (index + 1 + i) % data.drills.length);
		index = order.find((i) => data.drills[i].due && !done[key(data.drills[i])]) ?? order[0];
		result = undefined;
	}
</script>

{#if !drill}
	<h1>Try again</h1>
	<p class="muted">No mistakes or blunders of yours have been found yet. Play or import some games first.</p>
{:else}
	<div class="split">
		<section>
			<div class="boardwrap">
				{#key key(drill)}
					<Board position={good?.position ?? drill.position} lastMove={good?.uci ?? drill.last ?? undefined} orientation={drill.color} interactive={!busy && !result?.ok} {onmove} {overlays} />
				{/key}
			</div>
			<div class="bar"><OverlayToggles {overlays} /></div>
		</section>
		<section>
			<h1>Try again <span class="muted">{left} due of {data.drills.length}</span></h1>
			{#if data.theme}<p><b>{data.theme.name}.</b> {data.theme.advice} <a href="/games/drill">All positions</a></p>{/if}
			<p class="muted">From your game against {drill.opponent ?? 'an unknown opponent'} on {new Date(drill.played_at).toLocaleDateString()}, move {moveNo.replace(/\.+$/, '')}. You are {drill.color === 'white' ? 'White' : 'Black'}.</p>
			<div class="card">
				{#if !result}
					<h2>{drill.punish ? 'Your opponent has just slipped' : 'You went wrong here'}</h2>
					<p>{drill.punish ? 'Find the move that makes the most of it.' : 'Find a better move than the one you played.'}</p>
					<p class="muted">{busy ? 'Checking your move…' : 'Play your move on the board.'}</p>
				{:else if result.ok}
					<p class="good">{result.san} is good{Math.round(result.drop) < 2 ? '.' : `, within ${Math.round(result.drop)} points of the engine's choice.`}</p>
					<p>In the game you played {moveNo} {result.played}. {result.summary}</p>
				{:else}
					<p class="bad">{result.san} gives away {Math.round(result.drop)} points of winning chance. Try another move.</p>
				{/if}
				{#if error}<p class="bad">{error}</p>{/if}
				<div class="bar">
					{#if result?.ok}
						<button class="primary" onclick={next}>Next position</button>
					{:else}
						<button onclick={next}>Skip</button>
					{/if}
					<a class="button" href="/games/{drill.game}?at={drill.ply}">{result?.ok ? 'See it in the game' : 'Show me the answer in the game'}</a>
				</div>
			</div>
			<p class="muted" style="font-size:13px">A move counts as good when it keeps within five points of winning chance of the engine's best move, at depth 12.</p>
		</section>
	</div>
{/if}
