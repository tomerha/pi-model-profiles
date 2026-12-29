import assert from "node:assert/strict";
import {
	mkdirSync,
	mkdtempSync,
	rmdirSync,
	unlinkSync,
	writeFileSync,
} from "node:fs";
import path from "node:path";
import test from "node:test";
import { registerProfiles } from "../src/selection.ts";

const profiles = {
	work: { provider: "company", model: "shared-id", thinking: "high" },
	personal: { provider: "home", model: "shared-id", thinking: "medium" },
};

function fixture(
	t,
	{ flag, directory, answer, mode = "tui", available = true } = {},
) {
	const root = mkdtempSync(path.resolve(".profiles-test-"));
	const config = path.join(root, ".pi");
	mkdirSync(config);
	const files = [];
	t.after(() => {
		for (const file of files) unlinkSync(file);
		rmdirSync(config);
		rmdirSync(root);
	});
	function write(name, data) {
		const file = path.join(config, name);
		writeFileSync(file, JSON.stringify(data));
		files.push(file);
	}
	write("model-profiles.json", profiles);
	if (directory) write("settings.json", directory);
	const events = {};
	const state = { choices: [], errors: [], stopped: false, switches: 0 };
	const ctx = {
		cwd: path.join(root, "child"),
		mode,
		hasUI: mode === "tui",
		modelRegistry: { find: (provider, id) => ({ provider, id }) },
		sessionManager: { getBranch: () => [] },
		shutdown: () => {
			state.stopped = true;
		},
		ui: {
			select: (_, choices) => {
				state.choices = choices;
				return choices[answer];
			},
			notify: (message, kind) => {
				if (kind === "error") state.errors.push(message);
			},
			confirm: () => {
				state.switches++;
				return state.accept;
			},
		},
	};
	const pi = {
		registerFlag() {},
		getFlag: () => flag,
		on: (name, handler) => {
			events[name] = handler;
		},
		setThinkingLevel: (value) => {
			state.thinking = value;
		},
		async setModel(model) {
			if (!available) return false;
			const previousModel = ctx.model;
			ctx.model = model;
			await events.model_select({ model, previousModel }, ctx);
			return true;
		},
	};
	registerProfiles(pi, config);
	const start = (reason = "startup") => events.session_start({ reason }, ctx);
	return { state, ctx, pi, start, input: events.input };
}

test("picker selects the exact provider and applies thinking after the model", async (t) => {
	const { start, ctx, state, input } = fixture(t, { answer: 1 });
	await start();
	assert.equal(state.choices.length, 2);
	assert.equal(ctx.model.provider, "home");
	assert.equal(state.thinking, "medium");
	assert.equal(input(), undefined);
});

test("resume marks the last assistant provider even if the startup model differs", async (t) => {
	const { start, ctx, state } = fixture(t, { answer: 0 });
	ctx.sessionManager.getBranch = () => [
		{ type: "message", message: { role: "assistant", provider: "home" } },
	];
	await start("resume");
	assert.match(state.choices[1], /previous provider/);
});

test("directory beats picker and sets its own thinking", async (t) => {
	const directory = {
		defaultProvider: "company",
		defaultModel: "shared-id",
		defaultThinkingLevel: "low",
	};
	const { start, state, ctx } = fixture(t, { directory });
	await start();
	assert.equal(ctx.model.provider, "company");
	assert.equal(state.thinking, "low");
	assert.deepEqual(state.choices, []);
});

test("a thinking-only rule does not silently choose a provider", async (t) => {
	const { start, state, ctx } = fixture(t, {
		directory: { defaultThinkingLevel: "low" },
		answer: 1,
	});
	await start();
	assert.equal(ctx.model.provider, "home");
	assert.equal(state.thinking, "low");
});

for (const [label, options, error] of [
	["escape", {}, null],
	["unknown name", { flag: "unknown" }, /Unknown/],
	["unavailable", { flag: "personal", available: false }, /Unavailable/],
	[
		"directory conflict",
		{
			flag: "personal",
			directory: { defaultProvider: "company", defaultModel: "shared-id" },
		},
		/conflicts/,
	],
]) {
	test(`${label}: stop and block the initial prompt`, async (t) => {
		const { start, ctx, state, input } = fixture(t, options);
		await start();
		assert.equal(state.stopped, true);
		assert.equal(ctx.model, undefined);
		assert.deepEqual(input(), { action: "handled" });
		if (error) assert.match(state.errors[0], error);
		else assert.deepEqual(state.errors, []);
	});
}

test("flag bypasses picker; decline restores the provider without recursion, accept changes profile", async (t) => {
	const { start, ctx, pi, state } = fixture(t, { flag: "work" });
	await start();
	assert.deepEqual(state.choices, []);
	assert.equal(state.thinking, "high");
	const next = { provider: "home", id: "shared-id" };
	state.accept = false;
	await pi.setModel(next);
	assert.equal(ctx.model.provider, "company");
	assert.equal(state.switches, 1);
	state.accept = true;
	await pi.setModel(next);
	assert.equal(ctx.model.provider, "home");
	assert.equal(state.switches, 2);
	assert.equal(state.thinking, "medium");
});

test("print mode keeps Pi's model without a flag", async (t) => {
	const { start, state, ctx, input } = fixture(t, { mode: "print" });
	await start();
	assert.deepEqual(state.choices, []);
	assert.equal(ctx.model, undefined);
	assert.equal(input(), undefined);
});
