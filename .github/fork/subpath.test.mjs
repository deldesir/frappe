// The sub-path's safety net in the desk (frappe/public/js/frappe/subpath.js), held by tests.
// The desk is served under a prefix (e.g. /erp). Whatever spells a bare root path through the
// address bar, a new window, fetch, XMLHttpRequest or a link gets the prefix put in front; a path
// already under it, an asset, another site and a protocol-relative address are left alone.
// The file is run in a sandbox with stand-ins for the browser objects it touches.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";

const SOURCE = readFileSync(new URL("../../frappe/public/js/frappe/subpath.js", import.meta.url), "utf8");

function load(prefix) {
	const seen = { pushState: [], replaceState: [], open: [], fetch: [], xhr: [] };
	function XMLHttpRequest() {}
	XMLHttpRequest.prototype.open = function (method, url) {
		seen.xhr.push(url);
	};
	const links = [];
	const element = (href) => {
		const el = {
			nodeType: 1,
			href,
			getAttribute: () => el.href,
			setAttribute: (_, v) => (el.href = v),
			matches: () => true,
			querySelectorAll: () => [],
		};
		return el;
	};
	const root = { nodeType: 1, matches: () => false, querySelectorAll: () => links };
	let observer;
	const sandbox = {
		frappe: { router: { _subpath_prefix: prefix } },
		history: {
			pushState: (s, t, url) => seen.pushState.push(url),
			replaceState: (s, t, url) => seen.replaceState.push(url),
		},
		window: { open: (url) => seen.open.push(url), fetch: (url) => seen.fetch.push(url) },
		XMLHttpRequest,
		MutationObserver: class {
			constructor(callback) {
				observer = callback;
			}
			observe() {}
		},
		document: { documentElement: root },
	};
	return { sandbox, seen, links, element, run: () => vm.runInNewContext(SOURCE, sandbox), mutate: (m) => observer(m) };
}

test("bare desk, app, api and login paths get the prefix; others are left alone", () => {
	const s = load("/erp");
	s.run();
	const spell = s.sandbox.frappe.router.spell_under_prefix;
	const cases = {
		"/desk": "/erp/desk",
		"/desk/item": "/erp/desk/item",
		"/app/build": "/erp/app/build",
		"/apps": "/erp/apps",
		"/api/method/ping": "/erp/api/method/ping",
		"/login?redirect-to=/desk": "/erp/login?redirect-to=/desk",
		"/website_script.js": "/erp/website_script.js",
		"/private/files/x.pdf": "/erp/private/files/x.pdf",
		"/erp/desk/item": "/erp/desk/item",
		"/erp": "/erp",
		"/assets/frappe/x.js": "/assets/frappe/x.js",
		"/deskx": "/deskx",
		"//cdn.example.test/x.js": "//cdn.example.test/x.js",
		"https://example.test/desk": "https://example.test/desk",
		"desk/item": "desk/item",
	};
	for (const [given, expected] of Object.entries(cases)) assert.equal(spell(given), expected, given);
	assert.equal(spell(undefined), undefined);
});

test("the address bar, new windows and requests go out under the prefix", () => {
	const s = load("/erp");
	s.run();
	const { history, window } = s.sandbox;
	history.pushState({}, "", "/desk/item");
	history.replaceState({}, "", "/erp/desk/user");
	window.open("/printview?doctype=Item");
	window.fetch("/api/method/ping");
	new s.sandbox.XMLHttpRequest().open("GET", "/api/method/x");
	assert.deepEqual(s.seen.pushState, ["/erp/desk/item"]);
	assert.deepEqual(s.seen.replaceState, ["/erp/desk/user"]);
	assert.deepEqual(s.seen.open, ["/erp/printview?doctype=Item"]);
	assert.deepEqual(s.seen.fetch, ["/erp/api/method/ping"]);
	assert.deepEqual(s.seen.xhr, ["/erp/api/method/x"]);
});

test("links get the prefix when the page loads and when they are added or changed", () => {
	const s = load("/erp");
	const first = s.element("/app/build");
	const asset = s.element("/assets/x.png");
	s.links.push(first, asset);
	s.run();
	assert.equal(first.href, "/erp/app/build");
	assert.equal(asset.href, "/assets/x.png");
	const added = s.element("/desk/todo");
	s.mutate([{ type: "childList", addedNodes: [added] }]);
	assert.equal(added.href, "/erp/desk/todo");
	first.href = "/desk/note";
	s.mutate([{ type: "attributes", target: first }]);
	assert.equal(first.href, "/erp/desk/note");
});

test("at the root there is nothing to spell and nothing is replaced", () => {
	const s = load("");
	const { history, window } = s.sandbox;
	const before = [history.pushState, window.fetch, s.sandbox.XMLHttpRequest.prototype.open];
	s.run();
	assert.deepEqual([history.pushState, window.fetch, s.sandbox.XMLHttpRequest.prototype.open], before);
	assert.equal(s.sandbox.frappe.router.spell_under_prefix, undefined);
});
