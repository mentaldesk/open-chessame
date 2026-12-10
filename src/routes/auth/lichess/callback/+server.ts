import { redirect } from '@sveltejs/kit';
import { finishLichessSignIn } from '#lib/server/account.ts';
import { syncer } from '#lib/server/syncer.ts';

const escape = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

function page(title: string, text: string, status = 200) {
	return new Response(
		`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Open Chessame</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0a1316;color:#e9e4d4;font:17px/1.5 system-ui,sans-serif}main{max-width:30em;padding:16px}h1{font-size:24px}</style>
<main><h1>${escape(title)}</h1><p>${escape(text)}</p></main></html>`,
		{ status, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
	);
}

const parentPort = (process as { parentPort?: { postMessage(message: unknown): void } }).parentPort;

export async function GET({ url }) {
	let back: string | undefined;
	try {
		const signedIn = await finishLichessSignIn(url.searchParams);
		void syncer.signIn(signedIn.token);
		parentPort?.postMessage('signed-in');
		if (!signedIn.back) return page(`Signed in as ${signedIn.token.lichess.username}`, 'You can close this tab and go back to Open Chessame.');
		back = signedIn.back;
	} catch (error) {
		return page("Couldn't sign in", (error as Error).message, 400);
	}
	redirect(303, back);
}
