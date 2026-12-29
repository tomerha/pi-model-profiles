import type {
	ExtensionAPI,
	ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import { directoryModel, directorySettings } from "./directory.ts";
import {
	type Profiles,
	matchingProfile,
	pickProfile,
	readProfiles,
} from "./profiles.ts";

export function registerProfiles(pi: ExtensionAPI, agentDir: string) {
	pi.registerFlag("profile", {
		type: "string",
		description: "Choose a named model profile instead of opening the picker",
	});

	let profiles: Profiles = new Map();
	let ready = false;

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
		ready = false;
		try {
			profiles = readProfiles(agentDir);
			const settings = directorySettings(ctx.cwd);
			const directory = directoryModel(settings, agentDir, ctx);
			const flag =
				event.reason === "startup" ? pi.getFlag("profile") : undefined;
			let name: string | undefined;
			if (flag !== undefined) {
				if (typeof flag !== "string" || !profiles.has(flag)) {
					throw new Error(
						`Unknown --profile '${flag}'. Choices: ${[...profiles.keys()].join(", ")}`,
					);
				}
				name = flag;
			} else if (
				!directory &&
				profiles.size &&
				ctx.mode === "tui" &&
				event.reason !== "reload"
			) {
				name = await pickProfile(profiles, ctx);
				if (!name) return stop(ctx);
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
			ready = true;
		} catch (error) {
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
