# update-pyproject-deps

[English](README.md) | [한국어](README.kr.md)

Python 의존성의 업데이트 후보를 확인하고, 지정한 범위만 수정하거나 보안 패치를 검토합니다. 후보를 찾은 단계, 파일에 반영한 단계, 잠금 파일 검증을 마친 단계, 취약점 해소를 확인한 단계를 구분해 보고합니다.

## 파일 구성

```text
update-pyproject-deps/
├─ SKILL.md
├─ SKILL.kr.md
├─ README.md
├─ README.kr.md
├─ references/
│  ├─ version-constraints.md
│  ├─ security-audit.md
│  ├─ reporting.md
│  └─ error-handling.md
└─ scripts/
   ├─ update_deps.py
   ├─ deps/
   │  ├─ __init__.py
   │  ├─ project.py
   │  ├─ releases.py
   │  ├─ direct.py
   │  ├─ audit.py
   │  └─ probe.py
   └─ tests/                 (개발용)
      ├─ conftest.py
      ├─ test_update_deps.py
      ├─ test_direct.py
      ├─ test_releases.py
      ├─ test_audit.py
      ├─ test_probe.py
      ├─ evals.json
      ├─ trigger_eval_set.json
      └─ fixtures/
```

## 파일별 역할

- [SKILL.md](SKILL.md)와 [SKILL.kr.md](SKILL.kr.md): 에이전트 실행 지침, 승인 범위, 작업 절차, 필수 출력 형식입니다.
- [버전 제약](references/version-constraints.md): 지원하는 선언, 상한 계산, 릴리스 날짜 제한과 예외를 설명합니다.
- [보안 감사](references/security-audit.md): 읽기 전용 검사, 취약점 입력, 임시 잠금 파일 비교와 수정 승인 절차입니다.
- [결과 보고](references/reporting.md)와 [오류 대응](references/error-handling.md): JSON을 사용자용 표, 가능한 원인, 결정할 사항으로 옮기는 기준입니다.
- [scripts/update_deps.py](scripts/update_deps.py): CLI 진입점입니다. 미리보기와 적용을 구분하고 임시 파일에 쓴 뒤 원본을 교체합니다. [프로젝트 파서](scripts/deps/project.py)는 공통 제약과 보고서 필드를 정의합니다.
- [직접 업데이트](scripts/deps/direct.py)는 [릴리스 조회](scripts/deps/releases.py)를 사용합니다. [보안 감사](scripts/deps/audit.py)는 [임시 잠금 파일 비교](scripts/deps/probe.py)를 바탕으로 하한 제거 여부를 판단합니다.

## 실행 요구사항

`scripts/update_deps.py` 옆에 `scripts/deps/`를 함께 둡니다. 진입 파일만 복사하면 실행되지 않습니다. 문서의 파일 경로 방식으로 실행하면 작업 디렉터리와 무관하게 `PYTHONPATH` 설정이나 `sys.path` 수정이 필요 없습니다. 저장소의 Pyrefly 검색 경로는 정적 분석 전용입니다.

uv와 Python 3.15t로 스크립트를 실행합니다. 인터프리터와 라이브러리 요구사항은 스크립트 안에 선언되어 있습니다. 대상 프로젝트의 의존성을 설치하지 않으며, 처음 실행할 때 인터프리터나 라이브러리 다운로드가 필요할 수 있습니다. 공개 릴리스 조회에는 허용된 PyPI 접근이 필요합니다. 실시간 감사에는 승인된 서비스, 감사 기능을 지원하는 uv, 현재 프로젝트와 일치하는 잠금 파일이 필요합니다.

## 사용 범위

| 요청 | 처리 | 변경 파일 |
|---|---|---|
| 오래된 패키지 확인 | 조회가 허용된 전체 또는 지정 패키지 미리보기 | 기본적으로 없음 |
| 패키지 업데이트 | 요청한 직접 의존성만 적용 | 변경이 있을 때만 대상 TOML |
| 보안 확인 | 제공된 결과 검토 또는 현재 잠금 파일 감사 | 프로젝트 수정 없음 |
| 취약점 조치 | 제약 변경을 미리 보고 전체 변경 승인 받기 | 승인 후 대상 TOML |

`--output FILE`을 명시하면 미리보기에서도 보고서 파일을 씁니다. 잠금 파일 재생성, 환경 동기화, 보안 정책 수정은 별도 권한이 필요합니다. 비공개 인덱스 조회와 전체 설치 호환성 판정은 지원하지 않습니다.

## 핵심 흐름

1. 대상과 허용된 패키지 출처를 확인하고 조회·업데이트·감사·보안 조치 중 하나를 선택합니다.
2. 직접 의존성은 제약 형식을 보존하며 안정판을 조회합니다. 보안 조치는 전이 의존성의 하한을 바꾸기 전에 직접 의존성으로 해결할 수 있는지 검토합니다.
3. 결과와 실제 변경을 대조합니다. 업데이트 요청은 변경이 없어도 권한과 잠금 파일 상태가 허용하면 보안 검사를 진행합니다. 검사만으로 자동 수정하지 않습니다.
4. 변경·실패·결정할 사항과 실제로 수행한 검증을 보고합니다.

## 개발 및 검증

소스 저장소 루트에서 실행합니다.

```bash
uv run pytest in-progress/update-pyproject-deps
uv run --script --python 3.15t in-progress/update-pyproject-deps/scripts/update_deps.py --help
```

- 오프라인 Python 테스트는 스크립트 동작을 검증합니다. 필요한 곳에서 네트워크와 의존성 해석기의 응답을 대체합니다.
- `scripts/tests/evals.json`은 사례마다 새 디렉터리에 해당 예제 파일을 `pyproject.toml`로 복사합니다. 감사 파일이 있으면 별도로 복사합니다. 명시된 릴리스·잠금 파일·서비스 조건을 모의 환경에서 재현합니다. 변경 내역과 최종 답변을 **항목별로** 판정하고 결과와 근거는 예제 파일 밖에 기록합니다. Python 테스트만으로 에이전트 답변이 평가되지는 않습니다.
- `scripts/tests/trigger_eval_set.json`은 스킬 설명을 기준으로 호출 여부를 별도 평가합니다. 예제 버전과 취약점 정보는 테스트 입력이며 실제 보안 권고가 아닙니다.

편집용 소스에서 배포합니다. 실행본에는 지침과 스크립트가 포함되고 테스트 및 캐시는 제외됩니다.
