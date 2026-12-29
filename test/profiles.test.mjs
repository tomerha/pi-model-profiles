import assert from "node:assert/strict";
import {
	mkdirSync,
	mkdtempSync,
	rmdirSync,
	unlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { registerProfiles } from "../src/selection.ts";

const profiles = {
	work: { provider: "company", model: "shared-id", thinking: "high" },
	personal: { provider: "home", model: "shared-id", thinking: "medium" },
};

function fixture(
	t,
	{
		flag,
		defaultThinkingLevel,
		directory,
		answer,
		mode = "tui",
		available = true,
		saved = false,
		applyOnResume,
		modelProfiles = { profiles, applyOnResume },
	} = {},
) {
	const prefix = path.join(tmpdir(), "profiles-test-");
	const root = mkdtempSync(prefix);
	const projectConfig = path.join(root, ".pi");
	mkdirSync(projectConfig);
	const files = [];
	t.after(() => {
		for (const file of files) unlinkSync(file);
		rmdirSync(projectConfig);
		rmdirSync(root);
	});
	function write(name, data) {
		const file = path.join(root, name);
		writeFileSync(file, JSON.stringify(data));
		files.push(file);
	}
	write("settings.json", { modelProfiles, defaultThinkingLevel });
	if (saved) write("session.jsonl", { type: "session" });
	if (directory) write(".pi/settings.json", directory);
	const events = {};
	const state = {
		choices: [],
		errors: [],
		info: [],
		stopped: false,
		switches: 0,
	};
	const ctx = {
		cwd: path.join(root, "child"),
		mode,
		hasUI: mode === "tui",
		modelRegistry: { find: (provider, id) => ({ provider, id }) },
		sessionManager: {
			getSessionFile: () => path.join(root, "session.jsonl"),
		},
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
				if (kind === "info") state.info.push(message);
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
		getThinkingLevel: () => state.thinking,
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
	registerProfiles(pi, root);
	const start = (reason = "startup") => events.session_start({ reason }, ctx);
	const rule = path.join(projectConfig, "settings.json");
	return { state, ctx, pi, start, input: events.input, rule, root };
}

test("picker selects the exact provider and applies thinking after the model", async (t) => {
	const { start, ctx, state, input } = fixture(t, { answer: 1 });
	await start();
	assert.equal(state.choices.length, 2);
	assert.equal(ctx.model.provider, "home");
	assert.equal(state.thinking, "medium");
	assert.equal(input(), undefined);
});

const workRule = {
	defaultProvider: "company",
	defaultModel: "shared-id",
	defaultThinkingLevel: "low",
};

const workProfile = { modelProfiles: { defaultProfile: "work" } };

test("directory profile skips the picker and sets thinking", async (t) => {
	const { start, ctx, state, rule } = fixture(t, { directory: workProfile });
	await start();
	assert.deepEqual(state.info, [
		`Applied profile "work" (company/shared-id) from ${rule}; thinking: high`,
	]);
	assert.deepEqual(state.choices, []);
	assert.equal(ctx.model.provider, "company");
	assert.equal(state.thinking, "high");
});

test("a child thinking override preserves the parent profile", async (t) => {
	const { start, ctx, state, rule } = fixture(t, { directory: workProfile });
	const dir = path.join(ctx.cwd, ".pi");
	mkdirSync(dir, { recursive: true });
	const file = path.join(dir, "settings.json");
	writeFileSync(file, JSON.stringify({ defaultThinkingLevel: "low" }));
	await start();
	unlinkSync(file);
	rmdirSync(dir);
	rmdirSync(ctx.cwd);
	assert.deepEqual(state.info, [
		`Applied profile "work" (company/shared-id) from ${rule}; thinking: low from ${file}`,
	]);
	assert.equal(ctx.model.provider, "company");
	assert.equal(state.thinking, "low");
});

test("a model rule reports global thinking separately", async (t) => {
	const { start, state, rule, root } = fixture(t, {
		directory: { ...workRule, defaultThinkingLevel: undefined },
		defaultThinkingLevel: "medium",
	});
	await start();
	assert.deepEqual(state.info, [
		`Applied company/shared-id from ${rule}; thinking: medium from ${root}/settings.json`,
	]);
});

test("a thinking-only rule reports only the applied level", async (t) => {
	const { start, state, rule } = fixture(t, {
		directory: { defaultThinkingLevel: "low" },
		modelProfiles: {},
	});
	await start();
	assert.deepEqual(state.info, [`Applied thinking: low from ${rule}`]);
});

for (const [label, options, reason] of [
	["explicit flag", { directory: workProfile, flag: "work" }],
	["picker", { answer: 0, directory: { defaultThinkingLevel: "low" } }],
	["no settings", { modelProfiles: {} }],
	["print mode", { directory: workRule, mode: "print" }],
	["new session", { directory: workRule }, "new"],
	["session switch", { directory: workRule, applyOnResume: true }, "resume"],
]) {
	test(`${label}: no automatic startup notice`, async (t) => {
		const { start, state } = fixture(t, options);
		await start(reason);
		assert.equal(state.stopped, false);
		assert.deepEqual(state.info, []);
	});
}

test("directory rules work without global profiles", async (t) => {
	const { start, ctx } = fixture(t, { directory: workRule, modelProfiles: {} });
	await start();
	assert.equal(ctx.model.provider, "company");
});

for (const [reason, applyOnResume] of [
	["startup", undefined],
	["resume", false],
	["reload", true],
	["fork", true],
]) {
	test(`${reason} with applyOnResume=${applyOnResume} leaves existing sessions alone`, async (t) => {
		const { start, ctx, pi, state, input } = fixture(t, {
			saved: true,
			applyOnResume,
			flag: "personal",
			directory: workRule,
		});
		const restored = { provider: "other", id: "unknown" };
		ctx.model = restored;
		await start(reason);
		assert.equal(ctx.model, restored);
		assert.deepEqual(state.choices, []);
		assert.deepEqual(state.errors, []);
		assert.equal(state.stopped, false);
		assert.equal(input(), undefined);
		await pi.setModel({ provider: "home", id: "shared-id" });
		assert.equal(state.switches, 0);
		assert.equal(state.thinking, undefined);
	});
}

test("opted-in CLI resume keeps a matching model and its current thinking", async (t) => {
	const { start, ctx, state, input } = fixture(t, {
		saved: true,
		applyOnResume: true,
	});
	const restored = { provider: "home", id: "shared-id" };
	ctx.model = restored;
	state.thinking = "low";
	await start();
	assert.deepEqual(state.choices, []);
	assert.equal(ctx.model, restored);
	assert.equal(state.thinking, "low");
	assert.equal(input(), undefined);
});

for (const [provider, id] of [
	["other", "shared-id"],
	["home", "other-id"],
]) {
	test(`opted-in resume prompts for unmatched ${provider}/${id}`, async (t) => {
		const { start, ctx, state } = fixture(t, {
			applyOnResume: true,
			answer: 0,
		});
		ctx.model = { provider, id };
		await start("resume");
		assert.equal(state.choices.length, 2);
		assert.equal(ctx.model.provider, "company");
		assert.equal(state.thinking, "high");
	});
}

test("opted-in resume applies a directory rule before checking the restored model", async (t) => {
	const { start, ctx, state } = fixture(t, {
		applyOnResume: true,
		directory: workRule,
	});
	ctx.model = { provider: "home", id: "shared-id" };
	await start("resume");
	assert.equal(ctx.model.provider, "company");
	assert.equal(state.thinking, "low");
	assert.deepEqual(state.choices, []);
});

test("opted-in CLI resume honors --profile even when the current model matches", async (t) => {
	const { start, ctx, state } = fixture(t, {
		saved: true,
		applyOnResume: true,
		flag: "personal",
	});
	ctx.model = { provider: "company", id: "shared-id" };
	await start();
	assert.equal(ctx.model.provider, "home");
	assert.equal(state.thinking, "medium");
	assert.deepEqual(state.choices, []);
});

test("opted-in resume rejects conflicting directory and flag selections", async (t) => {
	const { start, state, input } = fixture(t, {
		saved: true,
		applyOnResume: true,
		flag: "personal",
		directory: workRule,
	});
	await start();
	assert.match(state.errors[0], /conflicts/);
	assert.deepEqual(input(), { action: "handled" });
});

test("a new session does not skip the picker when its default matches", async (t) => {
	const { start, ctx, state } = fixture(t, { applyOnResume: true, answer: 0 });
	ctx.model = { provider: "home", id: "shared-id" };
	await start();
	assert.equal(state.choices.length, 2);
	assert.equal(ctx.model.provider, "company");
});

test("/new opens the picker", async (t) => {
	const { start, state } = fixture(t, { answer: 0 });
	await start("new");
	assert.equal(state.choices.length, 2);
});

test("fresh in-memory startup opens the picker", async (t) => {
	const { start, state, ctx } = fixture(t, { answer: 0 });
	ctx.sessionManager.getSessionFile = () => undefined;
	await start();
	assert.equal(state.choices.length, 2);
});

test("directory beats picker and sets its own thinking", async (t) => {
	const { start, state, ctx } = fixture(t, { directory: workRule });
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
	[
		"invalid profiles",
		{ modelProfiles: { profiles: null } },
		/modelProfiles\.profiles/,
	],
	[
		"unknown directory profile",
		{ directory: { modelProfiles: { defaultProfile: "missing" } } },
		/Unknown modelProfiles/,
	],
	[
		"mixed directory rule",
		{ directory: { ...workProfile, defaultModel: "shared-id" } },
		/conflicts/,
	],
	[
		"different profile flag",
		{ directory: workProfile, flag: "personal" },
		/conflicts/,
	],
	["unknown name", { flag: "unknown" }, /Unknown/],
	["unavailable", { flag: "personal", available: false }, /Unavailable/],
	[
		"unavailable rule",
		{ directory: workRule, available: false },
		/Unavailable/,
	],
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
		assert.deepEqual(state.info, []);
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
