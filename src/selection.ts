import { existsSync } from "node:fs";
import type {
	ExtensionAPI,
	ExtensionContext,
	SessionStartEvent,
} from "@earendil-works/pi-coding-agent";
import {
	directoryModel,
	directorySettings,
	globalSettings,
} from "./directory.ts";
import {
	type Profiles,
	matchingProfile,
	parseProfiles,
	pickProfile,
} from "./profiles.ts";

// CLI resumes also report "startup". Pi assigns a fresh session a path
// but does not create the file until the conversation starts.
function isResume(event: SessionStartEvent, ctx: ExtensionContext) {
	if (event.reason !== "startup") return event.reason === "resume";
	const file = ctx.sessionManager.getSessionFile();
	return file !== undefined && existsSync(file);
}

export function registerProfiles(pi: ExtensionAPI, agentDir: string) {
	pi.registerFlag("profile", {
		type: "string",
		description: "Choose a named model profile instead of opening the picker",
	});

	let profiles: Profiles = new Map();
	let ready = true;

	// Shutdown can run concurrently with a prompt supplied on the command line.
	pi.on("input", () => {
		if (!ready) return { action: "handled" };
	});

	function stop(ctx: ExtensionContext, error?: unknown) {
		if (error) {
			const reason = error instanceof Error ? error.message : String(error);
			const message = `Model profiles: ${reason}`;
			if (ctx.hasUI) ctx.ui.notify(message, "error");
			else {
				console.error(message);
				process.exitCode = 1;
			}
		}
		ctx.shutdown();
	}

	pi.on("session_start", async (event, ctx) => {
		profiles.clear();
		ready = true;
		if (event.reason === "reload" || event.reason === "fork") return;

		try {
			const resumed = isResume(event, ctx);
			const global = globalSettings(agentDir);
			if (resumed && global.modelProfiles?.applyOnResume !== true) return;

			ready = false;
			profiles = parseProfiles(global.modelProfiles?.profiles);
			const settings = directorySettings(ctx.cwd);
			const directory = directoryModel(settings, global, ctx);
			const flag = event.reason === "new" ? undefined : pi.getFlag("profile");
			const preset = settings.modelProfiles?.defaultProfile;
			const requested = preset !== undefined ? preset : flag;
			let name: string | undefined;
			if (requested !== undefined) {
				if (typeof requested !== "string" || !profiles.has(requested)) {
					const source =
						preset !== undefined ? "modelProfiles.defaultProfile" : "--profile";
					const choices = [...profiles.keys()].join(", ");
					throw new Error(
						`Unknown ${source} '${requested}'. Choices: ${choices}`,
					);
				}
				if (flag !== undefined && flag !== requested) {
					throw new Error(
						`--profile ${flag} conflicts with directory profile ${requested}`,
					);
				}
				name = requested;
			} else if (!directory && profiles.size && ctx.mode === "tui") {
				const current = ctx.model;
				const keepModel =
					resumed &&
					current &&
					matchingProfile(profiles, current.provider, current.id);
				if (!keepModel) {
					name = await pickProfile(profiles, ctx);
					if (!name) return stop(ctx);
				}
			}

			const profile = name ? profiles.get(name) : undefined;
			if (
				directory &&
				profile &&
				(directory.provider !== profile.provider ||
					directory.model !== profile.model)
			) {
				throw new Error(
					`--profile ${name} conflicts with directory model ${directory.provider}/${directory.model}`,
				);
			}

			const target = directory ?? profile;
			if (target) {
				const model = ctx.modelRegistry.find(target.provider, target.model);
				if (!model || !(await pi.setModel(model))) {
					throw new Error(
						`Unavailable model: ${target.provider}/${target.model}`,
					);
				}
			}
			const thinking =
				directory?.thinking ??
				settings.defaultThinkingLevel ??
				profile?.thinking;
			if (thinking) pi.setThinkingLevel(thinking);
			if (
				event.reason === "startup" &&
				ctx.mode === "tui" &&
				flag === undefined &&
				(!name || preset !== undefined)
			) {
				const level = thinking && pi.getThinkingLevel();
				if (target) {
					const model = `${target.provider}/${target.model}`;
					const label = preset ? `profile "${preset}" (${model})` : model;
					let message = `Applied ${label} from ${settings.file}`;
					if (level) {
						const source =
							settings.thinkingFile ??
							(directory ? global.file : settings.file);
						message += `; thinking: ${level}`;
						if (source !== settings.file) message += ` from ${source}`;
					}
					ctx.ui.notify(message, "info");
				} else if (level) {
					ctx.ui.notify(
						`Applied thinking: ${level} from ${settings.thinkingFile}`,
						"info",
					);
				}
			}
			ready = true;
		} catch (error) {
			ready = false;
			stop(ctx, error);
		}
	});

	// Pi reports model changes after applying them. A declined switch must
	// restore the old model without triggering another confirmation.
	pi.on("model_select", async ({ model, previousModel }, ctx) => {
		if (!ready || !profiles.size || ctx.mode !== "tui") return;
		if (previousModel && model.provider !== previousModel.provider) {
			ready = false;
			try {
				const question = `Send this conversation to ${model.provider} instead of ${previousModel.provider}?`;
				const confirmed = await ctx.ui.confirm("Switch provider?", question);
				if (!confirmed && !(await pi.setModel(previousModel))) {
					throw new Error(
						`Cannot restore ${previousModel.provider}/${previousModel.id}`,
					);
				}
				ready = true;
				if (!confirmed) {
					// Pi prints the requested model after model_select returns.
					setImmediate(() => {
						ctx.ui.notify(
							`Switch cancelled. Using ${previousModel.provider}/${previousModel.id}.`,
							"info",
						);
					});
					return;
				}
			} catch (error) {
				return stop(ctx, error);
			}
		}
		const profile = matchingProfile(profiles, model.provider, model.id);
		if (profile) pi.setThinkingLevel(profile.thinking);
	});
}
