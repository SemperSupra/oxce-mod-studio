# Local project packer

A standalone, offline Go command for moving a directory of user-owned files. It writes a ZIP with a SHA-256 manifest and verifies every file before reporting success. It never uploads files or executes their contents.

Build with Go 1.23 or later from this directory.

    go build -o packer .
    packer pack /path/to/selected-folder /path/outside-folder/project.zip
    packer verify /path/outside-folder/project.zip
    packer unpack /path/outside-folder/project.zip /path/to/new-folder

Run `packer --help` for the short workflow, then `packer help pack`,
`packer help verify`, `packer help unpack`, or `packer help limits` for the
relevant details. The help output uses the executable's actual file name, so
the Windows build uses `packer.exe` in commands.

On Windows use `packer.exe`. The output archive and extraction directory must not already exist. Select only files you are entitled to use and review the folder for private material. Git metadata, symbolic links, special files, unsafe paths and collisions are refused. Empty directories are not preserved. The limit is 100,000 files and 16 GiB of file data. Keep an independent backup.

The browser workspace accepts its own `.oxce-project.json` format up to 32 MiB. This ZIP format is for local transfer and restoration. Direct browser ZIP import and remote upload are not implemented. Extract locally and select the needed files in the browser utility within its limits.
