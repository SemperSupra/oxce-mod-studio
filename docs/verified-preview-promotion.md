# Verified preview promotion

A successful source-build on a push to main triggers the promotion workflow.
It downloads the exact run's stage, receipt and readback plan, checks the stage
inventory and source commit, and recomputes the plan. Pull requests and manual
build-only runs cannot trigger promotion.

The deployment uses the existing github-pages environment and refuses a
superseded main commit. The live readback must pass. The original manual
workflow and R8 publisher remain available for recovery. Environment protection
depends on the repository's configured GitHub environment rules.

This workflow promotes the already reviewed public preview scope. A new game
snapshot still requires owner review in its source change. No private source or
credentials are included in the stage.
