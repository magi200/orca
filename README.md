# OrcaVIP: an unofficial personal build of Orca

This fork builds OrcaVIP, a personal version of [Orca](https://github.com/stablyai/orca) that installs beside the official app: a Windows app and the web app it serves. There is no iPhone app. It is **not** made, signed, reviewed or supported by the Orca team. If you want Orca, use the official app. Orca is MIT licensed, copyright (c) 2026 Lovecast Inc.; the licence is kept in [LICENSE](LICENSE) and in every source commit.

This branch, `private/automation`, holds only the automation. The app's source is elsewhere:

| Branch | What it holds |
| --- | --- |
| `private/main` | The patches, one or more commits each, on top of an upstream release |
| `private/source` | What was actually built: upstream release + patches, then the same tree renamed to OrcaVIP, two commits per build. Release tags point at the renamed one |
| `private/other-versions` | Second versions of patches, for another upstream layout |
| `private/ios-widgets` | Not built: the iPhone widget patches, kept in case they are wanted again |
| `main` and the PR branches | Untouched by this automation |

## What happens by itself

Every hour, [`sync.yml`](.github/workflows/sync.yml) looks for a new upstream **stable** release. When there is one it:

1. puts each patch on top of it, leaving out any patch that release already contains;
2. runs upstream's own changed-code gate (types, lint, unit tests, translations) on the patches, including the phone app's code because the web app is made from it, then renames the result to OrcaVIP and checks types and the affected tests again;
3. builds the server for SSH hosts and the Windows installer, then installs and starts the app on a throwaway machine;
4. uploads everything to a draft, checks each file, and only then publishes it. Installed Windows apps then offer the update.

**No step waits for a Mac.** Upstream's server lanes run in [`server-lanes.yml`](.github/workflows/server-lanes.yml); its two Mac lanes are ignored, and that run is cancelled once all the others have passed, so it always shows as cancelled. The app can therefore set up Linux and Windows SSH hosts, but not a Mac: it says that it has no server build for that system.

When GitHub has no free machine at all, [`retry.yml`](.github/workflows/retry.yml) runs only the unfinished jobs again.

If any step fails, nothing is published and the previous release stays current. One issue, **Automatic updates have stopped**, opens and is edited while the problem lasts. It closes itself after a run succeeds. A second issue, **Updates work; something small needs a look**, lists optional patches that were left out, phone text that still needs translating, and pull requests that have moved on since their patch was made.

Once a day, [`forecast.yml`](.github/workflows/forecast.yml) tries all patches on upstream's `main`, and checks the types of the result and that the web app builds, without publishing or pushing anything. The issue **Patches will conflict with the next Orca release** is open while some do not fit.

The app version equals the upstream version it was built from, except for a private revision (see [Between two upstream releases](#between-two-upstream-releases)). Versions always sort correctly.

## The name

Everything that keeps OrcaVIP apart from official Orca is in one patch, `orcavip-identity`: a table of rules in `config/scripts/private-build/app-identity-rules.mjs` and the script that applies it. No other patch knows about the name; write them under upstream's names.

The build stops, and the issue says why, when upstream moves something a rule relies on or when a name shared with official Orca comes back. The packaged app is checked once more by [`verify-windows-build.mjs`](scripts/verify-windows-build.mjs).

After changing the identity, the updater or the installer, run [`prove-side-by-side.yml`](.github/workflows/prove-side-by-side.yml) with the ID of a build. It installs both apps in either order, runs them together, updates and uninstalls one, and checks that the other was left alone. It also turns the web sign-in on with throwaway details, and, given the ID of an earlier build, brings that one to the new one with its data and its sign-in setting kept: through its own updater when the version is higher, by hand and back again when it is the same. It also opens bots, a group, Settings and Automations in the installed app and checks that exactly the open bot is marked; `marks_only` runs just that.

## Changing the patches

Each commit on `private/main` ends with trailers:

```
Private-Patch: <short id>
Upstream-PR: <number>        (if it is also an upstream pull request)
Upstream-PR-Head: <commit>   (the pull request commit this patch was made from)
Also-Merged-By: <number>     (another pull request that contains it)
Based-On-PR: <number>        (it grew out of this pull request but holds more)
Only-With: <path>            (only on private/other-versions, see below)
```

**Required or optional.** `patches` in [`stack.json`](stack.json) says which; a patch not listed is required. When an optional patch conflicts, the release goes out without it and names it in its notes and in the issue. When a required one conflicts, nothing is published. The OrcaVIP identity (which also holds the list of SSH servers), the update source, the web app and the web sign-in can never be optional: a release without them could replace official Orca, update from elsewhere, or weaken the sign-in. The code refuses that setting, and [the tests](scripts/apply-patches.test.mjs) check it.

The stack is every commit from the tip down to the upstream release it stands on. A commit in between without `Private-Patch` stops the build with an error that names it, because the patches below it would otherwise be left out. A patch is left out when its pull request is merged *and* inside the release being built, or when applying it changes nothing. A patch with `Based-On-PR` is never left out: once that pull request is inside a release, nothing is published (or it is left out, if optional) and the issue asks for the two to be fitted together. Remove the trailer when that is done.

**Another branch**, such as the Vietnamese phone translation on `private/vietnamese`, is an entry in [`stack.json`](stack.json). While `enabled` is `true`, its commits ahead of upstream `main` go on top of the stack. Its `gapReport` script lists phone text that upstream added or changed since it was translated; the list goes into the issue and never blocks a release. An entry with `topOnly` takes only that branch's top commits carrying a `Private-Patch` trailer.

A changed patch ships with the next upstream release. Pushing to `private/main` alone never publishes anything.

The quiet hours and browser recovery patches start on `private/quiet-release-stack` after the other patches. Its `topOnly` entry uses `ownBase` because the two patches edit eight files supplied or changed by earlier patches. The same alternate-base rule described below applies. Their versions for the newer draft tracker layout live on `private/other-versions`. Each patch is optional and the forecast reports conflicts separately.

### Between two upstream releases

To bring changed patches to installed apps sooner, start a private revision: set `revision` in [`revision.json`](revision.json) to the next number, with `upstream` naming the release that is out now, and push that to this branch. The next hourly run builds it with every check a release gets.

| | First revision of 1.4.322 |
| --- | --- |
| Release tag | `v1.4.322+vip.1` |
| Version in the app | `1.4.323-vip.1`, which is above 1.4.322 and below 1.4.323 |

- A revision counts only for the upstream release it names. When upstream moves on, the file is ignored and needs no reset.
- `build-only` with `upstream_tag` `main` and the next version as `pretend_release` runs the whole build on upstream's `main`.
- Try it first with `build-only`: `pretend_release` builds as any release, for example `v1.4.322+vip.1`, without touching the file.
- The tag looks odd on purpose: OrcaVIP 1.4.322 ignores tags of prereleases, and takes the version from the update file.

After a release, [`prove-published.yml`](.github/workflows/prove-published.yml) lets an earlier build, with data in it, update itself from GitHub on throwaway machines, once by clicking the real buttons beside a running official Orca.

### When a patch conflicts

The issue names the patch, the files and the upstream version. In a clone with both remotes:

```
git fetch upstream tag vX.Y.Z --no-tags
git fetch fork private/main
git switch -C private/main fork/private/main
git rebase --onto vX.Y.Z <the commit just below the first Private-Patch commit>
# resolve, then:
git push --force-with-lease fork private/main
```

The next hourly run picks it up. To give up a patch, drop its commit instead.

To prepare a patch *before* the release that needs it, leave `private/main` alone and commit the version for upstream's `main` on `private/other-versions`, with the same `Private-Patch` and an `Only-With` trailer naming a file that exists only in the new layout. A release that has that file gets this version; any other gets the one on `private/main`. The branch is upstream's `main` with only such commits on top. All commits of a patch are replaced together, so its version there must hold the whole patch. When a patch changes files that another patch adds, the commit just below the versions holds those files: it has no `Private-Patch`, its subject starts with "Refresh the alternate patch base", and it stands directly on upstream's `main`. Name more than one file with several `Only-With` lines; all must exist. Once a release uses it, move it to `private/main` at leisure.

A release between two layouts can need versions of its own. They go on a branch that stands on that release, listed under `otherVersions` in `stack.json`. Give each version `Only-With` files so that every release finds exactly one version of a patch.

## Checking a download

There is no code-signing certificate. The Windows updater checks every download against the SHA-512 in the release manifest, but it cannot check *who* made it: anyone who can publish releases on this repository can ship an update. Protect the account with two-factor sign-in. To check that a file came from this workflow:

```
gh attestation verify orcavip-windows-setup.exe --repo magi200/orca
```

## Keeping the schedule alive

GitHub turns off schedules in a public repository after 60 days without activity. Every hourly run checks the age of the last commit here and commits `state/heartbeat` when it is more than 20 days old. If that fails, the issue above opens.

## Undoing this

This branch is the repository's default branch because GitHub only runs schedules from there. To switch back:

```
gh repo edit magi200/orca --default-branch main
```

That also stops the schedule. `main` still contains upstream's own workflows; they are limited to the upstream repository or need its secrets, but check the Actions tab after switching.
