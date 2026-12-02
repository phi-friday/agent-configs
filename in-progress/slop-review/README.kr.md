# slop-review

[English](README.md) | [한국어](README.kr.md)

실제 이점 없이 복잡성을 더하는 코드를 검토하는 개발 중 스킬입니다. 패턴을 발견했을 때 고칠지, 이유가 있어 유지할지, 근거를 더 모을지 판단합니다. 체크리스트는 수정 목록이 아니라 10개 케이스를 모두 평가했는지 표시하는 용도입니다.

## 사용 예시

에이전트에게 [SKILL.kr.md](SKILL.kr.md)를 읽게 한 뒤 diff나 파일 범위를 지정합니다.

> 이 diff에서 slop을 찾아줘. 수정할 것, 유지할 것, 근거가 더 필요한 것을 구분하고 케이스별 점검 여부도 보여줘. 파일은 수정하지 마.

변경을 원하면 근거가 확인된 항목을 고쳐 달라고 명시합니다. 예를 들어 정확한 로그 문구를 검사하는 테스트는 취약할 수 있지만, 알림이 그 문구에 의존한다면 실제 계약을 보호하는 테스트입니다.

## 파일 구성

- [SKILL.md](SKILL.md)와 [SKILL.kr.md](SKILL.kr.md)는 같은 작업 흐름과 케이스 점검 체크리스트를 담고 있습니다.
- `references/`에는 원문 케이스마다 가이드를 하나씩 둡니다. 하위 항목인 **Insanity-Driven Tests**도 별도 가이드입니다. 각 가이드는 실제 Before/After 코드로 무엇이 문제인지, 왜 그렇게 고치는지, 어떻게 검증하는지를 보여줍니다. [약한 테스트 단언](references/paranoia-driven-tests.md#code-example)이나 [XML 파싱](references/parsing-xml-with-regexes.md#code-example) 예시부터 볼 수 있습니다.

## 출처

Ohad Ravid의 [The Big List of Slop](https://ohadravid.github.io/posts/2026-11-list-of-slop/)을 바탕으로 작성했습니다. 케이스 이름은 원문에서 가져왔고, 가이드는 해당 아이디어를 코드 리뷰에 적용할 수 있도록 정리했습니다. 우선순위는 원문 등급 대신 실제 코드에 미치는 영향으로 판단합니다.
