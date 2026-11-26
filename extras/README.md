# Apps that ship with Glass Home

Every `*.apk` here is packed into Glass Home (as `assets/extras/`) and offered under
Settings > Apps > "Comes with Glass Home": Install, Update (when this copy is newer than the one
on the TV) or Open. The APKs stay out of git (see `.gitignore`); put the current builds here before
running `build.ps1`.

- `earthrise.apk`: Earthrise, the Spotify visualizer (repo `JASMEHRR/earthrise`,
  `E:\imp\projects\earthrise-visualizer`). Use a release build signed with Earthrise's own key so it
  can update an Earthrise already on the TV.
