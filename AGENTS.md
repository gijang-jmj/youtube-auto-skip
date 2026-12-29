# youtube-auto-skip

- Chrome 확장 프로그램은 Manifest V3, Vanilla JavaScript, HTML, CSS를 기본으로 한다.
- 공식 건너뛰기 버튼이 활성화된 경우만 동작하도록 설계한다. 권한과 호스트 범위는 최소화한다.
- 설정은 Chrome Storage API를 우선하고 DOM 변화 감지에는 MutationObserver를 검토한다.
- 프레임워크, 번들러, 새 의존성은 필요성을 먼저 확인한다.
- 테스트는 Playwright Chromium과 독립된 임시 프로필을 사용한다. 개인 Chrome 데이터와 실제 광고에 의존하지 않는다.
- 변경 후 `npm test`를 실행한다. 환경 확인용 테스트와 제품 동작 검증은 구분한다.
