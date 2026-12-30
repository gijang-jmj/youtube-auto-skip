# YouTube Auto Skip 0.3.1

데스크톱 Chrome의 `https://www.youtube.com/*`에서 동작하는 Manifest V3 확장 프로그램입니다. 광고 표시 중 공식 건너뛰기 버튼이 보이고 활성화되면 한 번 누릅니다.

## 릴리즈 다운로드

[GitHub 릴리즈 v0.3.1](https://github.com/gijang-jmj/youtube-auto-skip/releases/tag/v0.3.1)에서 아래 두 ZIP 중 하나를 내려받으세요. ZIP으로 설치할 때는 Node.js가 필요하지 않습니다.

| 버전 | 설치용 ZIP 다운로드 | 권한 |
|---|---|---|
| 브라우저 입력판 | [youtube-auto-skip-browser-input-0.3.1.zip](https://github.com/gijang-jmj/youtube-auto-skip/releases/download/v0.3.1/youtube-auto-skip-browser-input-0.3.1.zip) | storage, debugger |
| 기본판 | [youtube-auto-skip-0.3.1.zip](https://github.com/gijang-jmj/youtube-auto-skip/releases/download/v0.3.1/youtube-auto-skip-0.3.1.zip) | storage |

기본판은 JavaScript 클릭을 사용합니다. 실제 YouTube에서 클릭 이벤트만 전달되고 광고가 계속되는 경우가 확인됐습니다. 브라우저 입력판은 Chrome의 입력 기능으로 공식 버튼을 누릅니다. 임시 Chromium에서 31초 광고를 약 5초에 건너뛰고 본 영상이 재생되는 것을 확인했습니다. 사이트 변경이나 환경에 따라 결과가 달라질 수 있습니다.

Chrome은 [debugger를 선택 권한으로 지원하지 않습니다](https://developer.chrome.com/docs/extensions/reference/api/permissions). 브라우저 입력판을 설치하면 다른 탭도 디버깅할 수 있는 강한 권한이 부여됩니다. 이 구현은 YouTube 최상위 문서에서 요청한 탭에만 연결하며, 버튼 위치에 다른 요소가 없는지 재확인한 뒤 입력을 보내고 연결을 해제합니다. Chrome의 디버깅 안내가 표시될 수 있습니다. 스위치를 끄면 자동 클릭은 중단되지만 권한은 유지됩니다. 권한을 없애려면 해당 확장을 삭제하세요.

## Chrome에 설치하기

1. **한 버전만 활성화하세요.** 이전 확장을 끄고 내려받은 ZIP을 계속 사용할 폴더에 풉니다.
2. Chrome에서 `chrome://extensions`를 열고 개발자 모드를 켭니다.
3. **압축해제된 확장 프로그램을 로드합니다**를 선택하고 `manifest.json`이 바로 보이는 폴더를 지정합니다. 설치 후 이 폴더를 유지합니다.
4. 열려 있던 YouTube 탭을 새로고침합니다. 브라우저 입력판은 확장 목록에 **YouTube Auto Skip (Browser Input)**으로 표시됩니다. 설치 폴더가 바뀌면 별개 확장으로 취급되므로 설정도 다시 확인합니다.
5. 업데이트할 때는 같은 폴더의 파일을 교체하고 확장 관리 화면에서 새로고침한 뒤 YouTube 탭도 새로고침합니다.

## 설정과 동작

- **광고 자동 건너뛰기**는 기본 ON입니다. 플레이어의 광고 표시와 공식 버튼의 클래스, 표시 상태, 비활성 속성을 확인합니다. 버튼을 감싼 요소에만 클래스가 있으면 한·영·일 문구를 추가 확인합니다. 비활성 버튼, 일반 영상, 건너뛰기 불가 광고에는 클릭하지 않습니다.
- **광고 음소거**는 기본 OFF입니다. ON이면 건너뛸 수 없는 광고도 음소거합니다. 음량 값은 바꾸지 않고 영상의 `muted`만 바꿉니다. 광고 종료, 설정 해제, 영상 교체 시 확장 프로그램이 직접 적용한 음소거만 해제합니다. 원래 음소거였거나 사용자가 직접 해제했다면 그 선택을 유지합니다.
- 두 설정을 모두 끄면 플레이어 감시가 중단됩니다. 설정은 이 브라우저 프로필의 `chrome.storage.local`에 저장합니다. 팝업 언어는 Chrome 언어를 따릅니다. 한국어, 영어, 일본어를 지원하며 테마는 시스템과 연동됩니다.
- 광고 요청 차단, 탐색, 가속, 페이지 새로고침, 외부 전송, 계정이나 시청 기록 수집은 하지 않습니다. 광고 중 팝업을 열면 그 시점의 버튼 탐색, 활성화 대기, 입력 실패 또는 클릭 후 버튼 잔류 상태를 확인할 수 있습니다.

## 한계와 실영상 확인

광고 감지는 YouTube의 공개 API가 아닌 플레이어 DOM에 의존합니다. 사이트 변경, 다른 플레이어 구조, 탭 절전, 광고 순번과 미디어 주소가 모두 유지되는 연속 광고 등에서는 감지나 중복 판별에 실패할 수 있습니다. 확장 프로그램을 광고 중 강제로 해제하면 음소거가 남을 수 있으므로 먼저 팝업에서 음소거를 끄세요.

실제 광고가 노출될 때 아래 다섯 단계를 별도로 확인합니다.

1. 광고가 정상 재생되고 `#movie_player`에 `ad-showing` 또는 `ad-interrupting`이 나타납니다.
2. 플레이어 안에서 공식 건너뛰기 버튼이 발견됩니다.
3. 버튼이 보이고 사용 가능한 상태로 바뀝니다.
4. 한 번의 클릭 이벤트가 전달됩니다. 기본판의 JavaScript `.click()`은 `isTrusted=false`, 브라우저 입력판의 실측 결과는 `isTrusted=true`였습니다.
5. 광고가 실제로 종료되고 본 영상 재생 시간이 증가하는지 확인합니다. 다음 광고가 있는 경우 연속 광고가 끝난 뒤 확인합니다.

4단계 후 광고가 계속되면 건너뛰기 실패입니다. 반복 클릭이나 신뢰된 입력 위조는 시도하지 않으므로 필요하면 직접 누르세요. 음소거는 별도로 켜고 광고가 끝난 뒤 기존 소리 설정을 확인하세요.

## 개발 및 패키징 (Windows CMD)

소스에서 기본판을 설치하려면 `extension` 폴더를 바로 로드하세요. 브라우저 입력판 폴더(`dist\browser-input`)와 두 버전의 설치용 ZIP은 프로젝트 루트에서 `npm run package`를 실행하면 `dist`에 생성됩니다.

개발과 테스트를 위해 Git과 Node.js LTS를 설치하고 저장소를 내려받은 폴더에서 실행합니다.

```cmd
npm ci
npm run browser:install
npm test
npm run package
```

의존성과 브라우저가 설치되어 있으면 `npm test`만 실행합니다. 패키징은 Windows 기본 `tar.exe`를 사용해 확장 프로그램 파일만 ZIP에 넣습니다.
Playwright를 업데이트한 뒤에는 `npm run browser:install`을 다시 실행합니다.

## 테스트 범위

`tests/environment.spec.js`는 시스템 임시 폴더에 권한이 없는 테스트용 확장과 별도 프로필을 만듭니다.
[Playwright 확장 프로그램 테스트 가이드](https://playwright.dev/docs/chrome-extensions)에 따라 Chromium을 persistent context로 실행하고 서비스 워커에서 확장 이름과 매니페스트 버전을 확인합니다.
종료 시 브라우저를 닫고 임시 폴더를 정리합니다. 개인 Chrome 프로필, YouTube 로그인, 실제 광고는 사용하지 않습니다.

`tests/extension.spec.js`는 실제 확장 폴더를 로드한 뒤 YouTube URL을 로컬 모의 페이지로 대체합니다. 광고 표시, 버튼 활성화, 클릭 수락과 거부, 모의 본 영상 프레임 진행, SPA 이동, 화면 모드, 설정 저장과 음소거 복원을 검사합니다. 모의 테스트 통과는 실제 광고 종료를 보장하지 않습니다.

## 유지보수

```cmd
git status --short
npm ls --depth=0
npm outdated
node --check tests\environment.spec.js
```
