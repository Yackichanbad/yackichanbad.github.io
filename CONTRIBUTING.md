# Contributing to Melo Studios

Musicians, testers, designers, translators and developers are all welcome. Please write issues and pull requests in English.

## Original work only

Melo Studios builds on common multitrack studio conventions, but its content is original.

- Do not copy code, visuals, sounds, text or presets from another product.
- Do not decompile a competing app to contribute here.
- For any sound or image, state the author and license in the pull request.

## Without coding

- **Measure latency** on your own hardware and attach the report to an issue (see the README).
- **Report a bug** with the device, browser, steps and expected result.
- **Suggest a feature** by describing the musical need before the solution.

## Writing code

1. Pick an issue and say that you are taking it.
2. Create a branch from `main`.
3. Check that `npm test` and `npm run build` pass.
4. Open a short pull request that covers a single topic.

Code, comments, commit messages and the interface are in English.

Three principles guide our choices:

- **Local first.** No core feature depends on a server.
- **Never lose a take.** Data safety comes before new features.
- **Few dependencies.** A new library must be justified and have a compatible license.

Any change to recording or playback must be checked with `npm run test:e2e` or measured on a real device.

By submitting a contribution, you agree that it is published under the [MPL 2.0 license](LICENSE).
