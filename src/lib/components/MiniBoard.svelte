<script lang="ts">
	import './board-theme.css';
	import { Board } from '../position.ts';
	import { parseSquare } from '../squares.ts';

	interface Props {
		fen: string;
		orientation: 'white' | 'black';
		arrows: { uci: string; colour: string }[];
		label: string;
	}
	let { fen, orientation, arrows, label }: Props = $props();

	const at = (square: number) => (orientation === 'white' ? { x: square & 7, y: 7 - (square >> 3) } : { x: 7 - (square & 7), y: square >> 3 });
	const pieces = $derived([...(Board.fromFen(fen) ?? [])].map(([square, p]) => ({ square, ...p, ...at(square) })));
	const shapes = $derived(arrows.map((a) => ({ colour: a.colour, ...arrow(a.uci) })));

	function arrow(uci: string) {
		const from = at(parseSquare(uci.slice(0, 2))!);
		const to = at(parseSquare(uci.slice(2, 4))!);
		const [x1, y1, x2, y2] = [from.x + 0.5, from.y + 0.5, to.x + 0.5, to.y + 0.5];
		const length = Math.hypot(x2 - x1, y2 - y1);
		const [dx, dy] = [(x2 - x1) / length, (y2 - y1) / length];
		const [bx, by] = [x2 - dx * 0.5, y2 - dy * 0.5];
		return { x1, y1, bx, by, head: `${x2},${y2} ${bx - dy * 0.3},${by + dx * 0.3} ${bx + dy * 0.3},${by - dx * 0.3}` };
	}
</script>

<div class="chessboard mini" role="img" aria-label={label}>
	{#each pieces as p (p.square)}
		<div class="piece {p.role} {p.color}" style:transform="translate({p.x * 100}%, {p.y * 100}%)"></div>
	{/each}
	<svg viewBox="0 0 8 8">
		{#each shapes as s, i (i)}
			<g class="halo"><line x1={s.x1} y1={s.y1} x2={s.bx} y2={s.by} /><polygon points={s.head} /></g>
		{/each}
		{#each shapes as s, i (i)}
			<g class="arrow" style:fill={s.colour} style:stroke={s.colour}><line x1={s.x1} y1={s.y1} x2={s.bx} y2={s.by} /><polygon points={s.head} /></g>
		{/each}
	</svg>
</div>

<style>
	.mini {
		aspect-ratio: 1;
		height: auto;
		border-radius: 3px;
	}
	svg {
		position: absolute;
		inset: 0;
		z-index: 3;
		width: 100%;
		height: 100%;
		pointer-events: none;
	}
	line {
		stroke-width: 0.17;
	}
	polygon {
		stroke-width: 0.04;
		stroke-linejoin: round;
	}
	.halo {
		fill: #fff;
		stroke: #fff;
		opacity: 0.75;
	}
	.halo line {
		stroke-width: 0.29;
	}
	.halo polygon {
		stroke-width: 0.16;
	}
	.arrow {
		opacity: 0.92;
	}
</style>
