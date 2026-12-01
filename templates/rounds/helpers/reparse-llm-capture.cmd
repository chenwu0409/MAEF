@echo off
rem ---------------------------------------------------------------------------
rem The offline re-parse of the captured vendor responses, as one standing
rem helper command.
rem
rem It answers the question "how many field records does the service really
rem get out of the responses the vendor already gave". It calls NO vendor:
rem the capture files ARE the responses, and they are re-read with the real
rem parser of the project (com.meetus.llm.LlmResponseParser), so the number
rem printed is the number the running service would produce.
rem
rem It prints one line per capture file:
rem   <file> contentLen=... rawFieldKeys=... withRepair=elems:N
rem          withoutRepair=... embeddedQuote=... distinctFields=...
rem and a TOTAL line, and, when exactly two captures carry field records, the
rem FIELDSET lines that say which fields only one of them has.
rem
rem Prerequisites:
rem   - Java/meetus-api/target/classes exists (the parser is read from the
rem     compiled classes of the project, not from a copy);
rem   - a JDK on PATH;
rem   - the slf4j-api jar in the local maven repository.
rem
rem Nothing is written: the parser is run from the source file next to this
rem script, in memory, and the capture directory is only read.
rem
rem One stderr line is normal and not a failure: "SLF4J(W): No SLF4J
rem providers were found." The parser only logs when it fails, and there is
rem no logging provider on this classpath, so nothing is lost. The exit code
rem of this script is the exit code of the probe.
rem ---------------------------------------------------------------------------
setlocal
if not defined MEETUS_PROJECT_ROOT set "MEETUS_PROJECT_ROOT=F:\projects\meetusmvp\meet-us"
if not defined MAEF_TRIAL_DIR set "MAEF_TRIAL_DIR=C:\Users\Public\maef-trial"
set "CAPTURE_DIR=%MAEF_TRIAL_DIR%\run-59\llm-capture"
set "CLASSES=%MEETUS_PROJECT_ROOT%\Java\meetus-api\target\classes"
set "SRC=%~dp0ReparseLlmCapture.java"

if not exist "%CAPTURE_DIR%" (
  echo no-capture-dir path=%CAPTURE_DIR%
  exit /b 0
)
if not exist "%CLASSES%" (
  echo no-compiled-classes path=%CLASSES%
  echo hint=build the backend first so that target/classes exists
  exit /b 0
)
if not exist "%SRC%" (
  echo no-probe-source path=%SRC%
  exit /b 1
)
where java >nul 2>nul
if errorlevel 1 (
  echo no-java-on-path
  exit /b 1
)

set "SLF4J="
rem The maven repository of the machine is NOT under %USERPROFILE% inside
rem the isolated session: the runner redirects USERPROFILE (and HOME) to
rem the home of the instance, while the repository of the machine lives
rem under the real profile of the user. The OS knows where that is even
rem when the environment variable points somewhere else, so the path is
rem asked of the OS. MAEF_M2_REPO overrides it.
set "M2REPO=%MAEF_M2_REPO%"
if not defined M2REPO for /f "usebackq delims=" %%v in (`powershell -NoProfile -NonInteractive -Command "[Environment]::GetFolderPath('UserProfile')"`) do set "M2REPO=%%v"
if not defined M2REPO set "M2REPO=%USERPROFILE%"
if defined M2REPO for /f "delims=" %%f in ('dir /b /s "%M2REPO%\.m2\repository\org\slf4j\slf4j-api\slf4j-api-*.jar" 2^>nul') do set "SLF4J=%%f"
if not defined SLF4J (
  echo no-slf4j-api-jar
  echo m2-repo=%M2REPO%
  exit /b 1
)

echo projectRoot=%MEETUS_PROJECT_ROOT%
echo captureDir=%CAPTURE_DIR%
echo classes=%CLASSES%
for %%f in ("%SLF4J%") do echo slf4jJar=%%~nxf
echo ---- offline re-parse, no vendor call
java -Dorg.slf4j.internal.verbosity=ERROR -cp "%CLASSES%;%SLF4J%" "%SRC%" "%CAPTURE_DIR%"
set "RC=%ERRORLEVEL%"
exit /b %RC%
