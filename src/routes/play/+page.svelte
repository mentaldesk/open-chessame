<script lang="ts">
	import { goto } from '$app/navigation';
	import { untrack } from 'svelte';
	import { COACH_LEVELS } from '#lib/coaching.ts';
	import { levelName, opponent } from '#lib/levels.ts';
	import { post } from '#lib/line.ts';

	let { data } = $props();
	let level = $state(untrack(() => data.level));
	let color = $state<'white' | 'black' | 'random'>('white');
	let opening = $state('');
	let coaching = $state(untrack(() => data.coaching));
	let busy = $state(false);

	const chosen = $derived(data.levels.find((l) => l.level === level));
	const facing = $derived(color === 'black' ? 'black' : 'white');
	const foe = $derived(opponent(level ?? 1, facing));

	async function start() {
		busy = true;
		const side = color === 'random' ? (Math.random() < 0.5 ? 'white' : 'black') : color;
		const game = await post<{ id: string }>('/api/play', { action: 'new', level, color: side, opening: opening || undefined, coaching });
		await goto(`/play/${game.id}`);
	}
</script>

<h1>Play a game</h1>
<p class="muted">A full game against Maia, an engine trained to play the moves people play. The game is saved to My games and analysed when it ends.</p>

{#if !data.levels.length}
	<div class="card"><p>Maia is not installed. Run <code>pnpm maia</code>.</p></div>
{:else}
	<div class="card frame">
		<div class="chosen">
			<img src={foe.portrait} alt="" />
			<div>
				<h2>Level {level}: {foe.name} <span class="muted">{levelName(level ?? 1)}</span></h2>
				<p class="muted">
					Plays like a {chosen?.rating}-rated Lichess player, mistakes and all.
					{#if color === 'random'}You face the sea as White or the forest as Black, whichever side you get.{/if}
				</p>
				<div class="bar">
					<span>You play</span>
					{#each ['white', 'black', 'random'] as const as c (c)}
						<button aria-pressed={color === c} onclick={() => (color = c)}>{c[0].toUpperCase() + c.slice(1)}</button>
					{/each}
				</div>
				<div class="bar">
					<span>Start from</span>
					<select bind:value={opening}>
						<option value="">The first move</option>
						{#each data.openings as o (o.id)}<option value={o.id}>{o.name}</option>{/each}
					</select>
				</div>
				<div class="bar">
					<span>Coach</span>
					{#each COACH_LEVELS as l (l.level)}
						<button aria-pressed={coaching === l.level} onclick={() => (coaching = l.level)} title={l.says}>{l.name}</button>
					{/each}
				</div>
				<p class="muted">{COACH_LEVELS.find((l) => l.level === coaching)?.says} You can change it during the game.</p>
				<div class="bar"><button class="primary" onclick={start} disabled={busy}>Start game</button></div>
			</div>
		</div>
	</div>
	<div class="card">
		<h2>{facing === 'white' ? 'From the deep' : 'From the forest'}</h2>
		<div class="roster">
			{#each data.levels as l (l.level)}
				{@const who = opponent(l.level, facing)}
				<button class="foe" aria-pressed={level === l.level} onclick={() => (level = l.level)}>
					<img src={who.portrait} alt="" />
					<span class="number">{l.level}</span>
					<span class="caption"><b>{who.name}</b><br /><span class="muted">{levelName(l.level)}</span></span>
				</button>
			{/each}
		</div>
	</div>
{/if}

{#if data.unfinished.length}
	<div class="card">
		<h2>Unfinished games</h2>
		<table><tbody>
			{#each data.unfinished as g (g.id)}
				<tr><td>{new Date(g.played_at).toLocaleString()}</td><td>{g.opp_name}</td><td>as {g.color}</td><td><a href="/play/{g.id}">Continue</a></td></tr>
			{/each}
		</tbody></table>
	</div>
{/if}

<style>
	.chosen {
		display: grid;
		grid-template-columns: minmax(0, 180px) minmax(0, 1fr);
		gap: 20px;
		align-items: start;
	}
	.chosen img {
		width: 100%;
		border-radius: 12px;
		box-shadow: 0 0 0 2px var(--drift);
	}
	@media (max-width: 560px) {
		.chosen {
			grid-template-columns: 1fr;
		}
		.chosen img {
			max-width: 160px;
		}
	}
	.roster {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(130px, 1fr));
		gap: 10px;
	}
	.foe {
		position: relative;
		padding: 0;
		overflow: hidden;
		border-radius: 10px;
		background: #050b0d;
		text-align: left;
	}
	.foe img {
		display: block;
		width: 100%;
		aspect-ratio: 1;
		object-fit: cover;
	}
	.foe .number {
		position: absolute;
		top: 6px;
		left: 6px;
		font-weight: 700;
		font-size: 13px;
		background: rgb(5 11 13 / 0.85);
		padding: 2px 7px;
		border-radius: 6px;
	}
	.foe .caption {
		position: absolute;
		inset: auto 0 0 0;
		padding: 18px 8px 6px;
		background: linear-gradient(transparent, rgb(5 11 13 / 0.95));
		font-size: 13px;
		line-height: 1.2;
	}
	.foe[aria-pressed='true'] {
		box-shadow: 0 0 0 2px var(--variant), 0 0 24px rgb(63 182 196 / 0.4);
	}
</style>
