<script lang="ts">
	import { MASTERY, type Tree, type TreeMove } from '../types.ts';

	interface Props {
		tree: Tree;
		/** Position keys on the line currently shown on the board. */
		current: string[];
		onselect: (move: TreeMove) => void;
	}
	let { tree, current, onselect }: Props = $props();
	let open = $state<Record<string, boolean>>({});

	const children = (epd: string) => tree.moves[epd] ?? [];
	const isOpen = (move: TreeMove) => open[move.to] ?? current.includes(move.to);
</script>

{#snippet branch(epd: string, depth: number)}
	{#each children(epd) as move (move.uci)}
		<div class="row" class:active={current.at(-1) === move.to} style:padding-left="{depth * 14}px">
			{#if children(move.to).length}
				<button class="twist" onclick={() => (open[move.to] = !isOpen(move))} aria-label="Toggle branch">
					{isOpen(move) ? '▾' : '▸'}
				</button>
			{:else}
				<span class="twist"></span>
			{/if}
			<button class="move" onclick={() => onselect(move)}>
				<span class="dot m{move.mastery}" title={MASTERY[move.mastery]}></span>
				<span class="san {move.kind}">{move.ply % 2 === 1 ? `${(move.ply + 1) / 2}.` : '…'}{move.san}</span>
				{#if move.share !== null}<small>{Math.round(move.share * 100)}%</small>{/if}
				{#if tree.links[move.to]}<small>→ {tree.links[move.to].name}</small>{/if}
			</button>
		</div>
		{#if isOpen(move)}
			{@render branch(move.to, depth + 1)}
		{/if}
	{/each}
{/snippet}

<div class="tree">
	{@render branch(tree.start, 0)}
</div>

<style>
	.tree {
		font-size: 14px;
		max-height: 420px;
		overflow: auto;
	}
	.row {
		display: flex;
		align-items: center;
		border-radius: 4px;
	}
	.row.active {
		background: var(--hover);
	}
	.twist {
		width: 18px;
		border: 0;
		background: none;
		padding: 0;
		color: var(--muted);
		cursor: pointer;
	}
	.move {
		border: 0;
		background: none;
		padding: 2px 4px;
		display: flex;
		gap: 6px;
		align-items: center;
		cursor: pointer;
		color: var(--ink);
	}
	.san.mistake {
		color: var(--mistake);
	}
	.san.blunder {
		color: var(--blunder);
	}
	.san.punish {
		color: var(--muted);
		font-style: italic;
	}
	.san.main,
	.san.trunk {
		font-weight: 600;
	}
	small {
		color: var(--muted);
	}
</style>
