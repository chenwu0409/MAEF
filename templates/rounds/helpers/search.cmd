@echo off
rem ---------------------------------------------------------------------------
rem The search of the project, as one standing helper command.
rem
rem The parameters of the search may be given on the command line:
rem
rem   cmd /c F:/projects/MAEF/templates/rounds/helpers/search.cmd ^
rem        --root Java/meetus-api/src/main/java --pattern convertEnumField
rem
rem The options are:
rem
rem   --root <dir>        the directory the search starts in, inside the project
rem   --pattern <text>    the literal text the search looks for
rem   --ignore-case       the text is matched without regard to its case
rem   --regex             the text is a regular expression
rem   --include <ext>     only the files with that extension, with the dot
rem                        (for example .java); no wildcard is allowed here
rem   --max-results <n>   how many lines the search prints at most
rem
rem The parameters may also come from a request file, which the role writes
rem with its file tool:
rem
rem   Java/meetus-api/target/maef-requests/search.json
rem
rem The command line stays one whole string, because that is how the
rem whitelist of the round matches a command: the grant of this command
rem carries the marker of the arguments, so that one grant line covers
rem every search and not one line per pattern.
rem
rem The search never leaves the project, never calls the vendor and never
rem writes anything.
rem ---------------------------------------------------------------------------
setlocal
if not defined MEETUS_PROJECT_ROOT set "MEETUS_PROJECT_ROOT=F:\projects\meetusmvp\meet-us"
set "HERE=%~dp0"
set "MAEF_PROJECT_ROOT=%MEETUS_PROJECT_ROOT%"
call node "%HERE%maef-search.mjs" %*
exit /b %ERRORLEVEL%
