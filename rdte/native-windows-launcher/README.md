# Signal Frontier opening chapter installer control

This unsigned diagnostic builds the existing per-user NSIS installer and portable ZIP around the pinned unscored opening chapter. The game archive includes 117 original resources and runtime files. The launcher binds to their exact archive hash and verifies the installed package before opening it.

Play uses unmodified stock OXCE. The installer includes ModLab as a separate optional diagnostic tool. The stock and diagnostic engines retain their respective licenses and corresponding source.

The Windows runner exercises installation, a stock campaign with the installed launcher, save retention, and uninstall. The run retains bounded state receipts and cropped screenshots. The installer and portable ZIP serve the test runner and are outside the distributed evidence.

The portable run unpacks the same locked inputs in two independent directories, plays the stock chapter from the first, and reopens its save from the second. It verifies all packaged files after both runs and checks that no per-user installation was registered.
