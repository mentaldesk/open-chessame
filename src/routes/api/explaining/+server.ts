import { json } from '@sveltejs/kit';
import { pendingExplanations } from '#lib/server/slips.ts';

export const GET = () => json({ left: pendingExplanations() });
