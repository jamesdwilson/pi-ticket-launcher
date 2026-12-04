# Contributing

Clankers and humans are equally welcome. Contributions are [MIT licensed](LICENSE), and this project follows [NCoC](CODE_OF_CONDUCT.md) from [domgetter/NCoC](https://github.com/domgetter/NCoC).

## Validating changes

Every change must be validated by relevant tests. You can write the tests before or after the implementation. Existing tests are enough if they already exercise the changed behaviour; otherwise, add or update coverage. For a bug fix, include a regression test that catches the original bug.

In your pull request, say what you tested and give the command and result. For docs-only changes, check the affected links, commands or examples.

To report a wrong pick, give the expected issue, the actual selection or error, and the smallest **fictional** set of issue numbers, priorities, holds and dependencies that demonstrates the difference. Include whether you used a project board and the output of `pi --version` and `gh --version`. Do not send tokens, private issue bodies or session files.

See [TESTING.md](TESTING.md) for the test files, what each covers and how to run them. Unit tests should use local fixtures; CI should never need access to a contributor's board or model account.

Changes to selection or launch policy should include both a positive example and one where the launcher must refuse. Keep board priority separate from permission to start work. When an external effect is uncertain, report it rather than replaying it.
