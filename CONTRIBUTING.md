# Contributing

Clankers and humans are equally welcome. Contributions are [MIT licensed](LICENSE), and this project follows [NCoC](CODE_OF_CONDUCT.md) from [domgetter/NCoC](https://github.com/domgetter/NCoC).

## Test-driven development

For code changes, start with a focused test that fails for the reason you expect. Make the smallest change that turns it green. Run the full suite with `bun run test` before submitting. In your pull request, include the test command and what you saw before and after the fix. For a refactor, establish coverage of the existing behaviour first and keep it green. For a docs-only edit, verify the changed links or examples instead.

To report a wrong pick, give the expected issue, the actual selection or error, and the smallest **fictional** set of issue numbers, priorities, holds and dependencies that demonstrates the difference. Include whether you used a project board and the output of `pi --version` and `gh --version`. Do not send tokens, private issue bodies or session files.

Run the tests from the repository root using the test script in `package.json`. Unit tests should use local fixtures; CI should never need access to a contributor's board or model account.

Changes to selection or launch policy should include both a positive example and one where the launcher must refuse. Keep board priority separate from permission to start work. When an external effect is uncertain, report it rather than replaying it.
