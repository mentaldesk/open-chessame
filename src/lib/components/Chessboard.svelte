<script lang="ts">
	import './board-theme.css';
	import { Board as Placement } from '../position.ts';
	import { type Color, type Role, makeSquare, parseSquare, squareFile, squareRank } from '../squares.ts';
	import type { BoardPosition, Shape } from '../types.ts';
	import { squareAt } from './cells.ts';

	interface Props {
		position: BoardPosition;
		lastMove?: string;
		orientation: 'white' | 'black';
		interactive: boolean;
		onmove?: (uci: string) => void;
		shapes: Shape[];
		/** Extra classes for squares, such as the power heat map. */
		marks?: Map<number, string>;
	}
	let { position, lastMove, orientation, interactive, onmove, shapes, marks }: Props = $props();

	const BRUSH = { green: '#15781b', red: '#882020', yellow: '#e68f00' };
	const LINE = 10 / 64;

	interface Placed {
		id: number;
		square: number;
		color: Color;
		role: Role;
	}

	let el: HTMLElement;
	let selected = $state<number>();
	let drag = $state<{ from: number; x: number; y: number; moved: boolean; wasSelected: boolean; over?: number }>();

	const col = (sq: number) => (orientation === 'white' ? squareFile(sq) : 7 - squareFile(sq));
	const row = (sq: number) => (orientation === 'white' ? 7 - squareRank(sq) : squareRank(sq));
	const dests = $derived(new Map(Object.entries(position.dests).map(([from, tos]) => [parseSquare(from)!, tos.map((t) => parseSquare(t)!)])));
	const shown = $derived(selected !== undefined ? (dests.get(selected) ?? []) : []);
	const last = $derived(lastMove ? [parseSquare(lastMove.slice(0, 2)), parseSquare(lastMove.slice(2, 4))] : []);

	let nextId = 0;
	let previous: Placed[] = [];
	/** Keeps each piece's id and list order across positions: a re-created or reordered element jumps instead of sliding. */
	function follow(before: Placed[], now: Omit<Placed, 'id'>[]): Placed[] {
		const left = [...before];
		const take = (test: (p: Placed) => boolean, near: number) => {
			const fits = left.filter(test).sort((a, b) => distance(a.square, near) - distance(b.square, near));
			if (fits[0]) left.splice(left.indexOf(fits[0]), 1);
			return fits[0]?.id;
		};
		const same = now.map((p) => take((q) => q.square === p.square && q.color === p.color && q.role === p.role, p.square));
		const placed = now.map((p, i) => ({ ...p, id: same[i] ?? take((q) => q.color === p.color && q.role === p.role, p.square) ?? nextId++ }));
		return placed.sort((a, b) => a.id - b.id);
	}
	const distance = (a: number, b: number) => Math.max(Math.abs(squareFile(a) - squareFile(b)), Math.abs(squareRank(a) - squareRank(b)));

	const pieces = $derived((previous = follow(previous, [...(Placement.fromFen(position.fen) ?? [])].map(([square, p]) => ({ square, ...p })))));
	const dragged = $derived(drag?.moved ? pieces.find((p) => p.square === drag!.from) : undefined);
	const king = $derived(position.check ? pieces.find((p) => p.role === 'king' && p.color === position.turn)?.square : undefined);

	$effect(() => {
		void [position.fen, interactive];
		selected = undefined;
	});

	function move(from: number, to: number) {
		selected = undefined;
		onmove?.(makeSquare(from) + makeSquare(to));
	}

	function point(e: PointerEvent) {
		const r = el.getBoundingClientRect();
		return { x: ((e.clientX - r.left) / r.width) * 8 - 0.5, y: ((e.clientY - r.top) / r.height) * 8 - 0.5 };
	}

	function down(e: PointerEvent) {
		if (e.button !== 0 || !interactive) return;
		const sq = squareAt(e, el, orientation);
		if (sq === undefined) return;
		if (selected !== undefined && shown.includes(sq)) return move(selected, sq);
		if (!dests.has(sq)) return void (selected = undefined);
		e.preventDefault();
		el.setPointerCapture(e.pointerId);
		drag = { from: sq, ...point(e), moved: false, wasSelected: selected === sq };
		selected = sq;
	}

	function motion(e: PointerEvent) {
		if (!drag) return;
		const at = point(e);
		const moved = drag.moved || Math.hypot(at.x - col(drag.from), at.y - row(drag.from)) > 0.1;
		drag = { ...drag, ...at, moved, over: squareAt(e, el, orientation) };
	}

	function up(e: PointerEvent) {
		if (!drag) return;
		const { from, moved, wasSelected } = drag;
		drag = undefined;
		const sq = squareAt(e, el, orientation);
		if (sq !== undefined && sq !== from && dests.get(from)?.includes(sq)) return move(from, sq);
		if ((moved && sq !== from) || (!moved && wasSelected)) selected = undefined;
	}

	function transform(p: Placed) {
		const [x, y] = p === dragged ? [drag!.x, drag!.y] : [col(p.square), row(p.square)];
		return `translate(${x * 100}%, ${y * 100}%)`;
	}

	function centre(square: string) {
		const sq = parseSquare(square)!;
		return [col(sq) + 0.5, row(sq) + 0.5];
	}

	function arrow(s: Shape) {
		const [x1, y1] = centre(s.orig), [x2, y2] = centre(s.dest!);
		const len = Math.hypot(x2 - x1, y2 - y1), dx = (x2 - x1) / len, dy = (y2 - y1) / len;
		const [bx, by] = [x2 - dx * 3 * LINE, y2 - dy * 3 * LINE];
		const head = [[x2, y2], [bx - dy * 2 * LINE, by + dx * 2 * LINE], [bx + dy * 2 * LINE, by - dx * 2 * LINE]];
		return { x1, y1, x2: x2 - dx * LINE, y2: y2 - dy * LINE, head: head.map((p) => p.join(',')).join(' ') };
	}
</script>

<div
	class="chessboard"
	class:interactive
	bind:this={el}
	role="presentation"
	onpointerdown={down}
	onpointermove={motion}
	onpointerup={up}
	onpointercancel={() => (drag = undefined)}
>
	{#each { length: 64 }, sq (sq)}
		<div
			class="square {marks?.get(sq) ?? ''}"
			class:last-move={last.includes(sq)}
			class:selected={selected === sq}
			class:check={king === sq}
			class:dest={shown.includes(sq)}
			class:hover={drag?.moved && drag.over === sq}
			class:occupied={shown.includes(sq) && pieces.some((p) => p.square === sq)}
			style:transform="translate({col(sq) * 100}%, {row(sq) * 100}%)"
		></div>
	{/each}
	{#each { length: 8 }, i (i)}
		<span class="coord rank" style:top="{i * 12.5}%">{orientation === 'white' ? 8 - i : i + 1}</span>
		<span class="coord file" style:left="{i * 12.5}%">{'abcdefgh'[orientation === 'white' ? i : 7 - i]}</span>
	{/each}
	{#if dragged}
		<div class="piece ghost {dragged.role} {dragged.color}" style:transform="translate({col(dragged.square) * 100}%, {row(dragged.square) * 100}%)"></div>
	{/if}
	{#each pieces as p (p.id)}
		<div class="piece {p.role} {p.color}" class:dragging={p === dragged} style:transform={transform(p)}></div>
	{/each}
	<svg class="shapes" viewBox="0 0 8 8" aria-hidden="true">
		{#each shapes as s, i (i)}
			{#if s.dest && s.dest !== s.orig}
				{@const a = arrow(s)}
				<g fill={BRUSH[s.brush]} stroke={BRUSH[s.brush]}>
					<line x1={a.x1} y1={a.y1} x2={a.x2} y2={a.y2} stroke-width={LINE} stroke-linecap="round" />
					<polygon points={a.head} stroke="none" />
				</g>
			{:else}
				{@const [cx, cy] = centre(s.orig)}
				<circle {cx} {cy} r={0.5 - 2 / 64} fill="none" stroke={BRUSH[s.brush]} stroke-width={4 / 64} />
			{/if}
		{/each}
	</svg>
</div>
