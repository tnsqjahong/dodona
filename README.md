# Dodona

**사람 한 명 한 명으로 이루어진 세계를 데이터로 세우고, 행동하기 전에 그 안에서 먼저
실행해 본다.**

도도나는 그리스의 오래된 신탁소다. 사람들은 무언가를 하기 전에 이곳을 찾아와 이렇게
하면 나을지 물었고, 답은 참나무의 수많은 잎이 흔들리는 소리에서 읽었다고 한다.

Dodona도 그렇게 한다. 수집한 원본에서 사람들을 한 명씩 세우고, 하려는 일을 넣으면
누가 왜 움직이는지 보여준다. 판단은 사람이 한다.

## 하는 일

1. **월드를 세운다.** 글, 답글, 반응, 숫자에서 사람마다 누구와 가깝고, 무엇에 움직이고,
   언제 있는지를 계산한다.
2. **먼저 실행해 본다.** 초안을 넣으면 누가 왜 반응할지, 숫자가 얼마나 될지, 어느 쪽이
   나은지 나온다. 가릴 수 없으면 최고를 고르지 않고, 알 수 없으면 모른다고 한다.
3. **채점한다.** 숨긴 글을 맞혀 보고, 단순한 추측보다 나은지 잰다.

파일을 읽어 계산하는 엔진이다. 계정, 키, DB, 인터넷이 필요 없고 아무것도 저장하지 않는다.
지금 실행해 볼 수 있는 행동은 소셜 채널의 글과 답글이다. 글을 써주지는 않는다.

## 돌려 보기

Node 22.18 이상과 pnpm이 필요하다.

```bash
pnpm install
```

가상 시장을 하나 만들고, 초안 둘을 그 안에서 실행해 본다.

```bash
node dist/cli.js market > market.batch.json
```

```bash
node dist/cli.js compare examples/drafts.json market.batch.json
```

```jsonc
{
  "best": "메뉴 소식",
  "drafts": [
    {
      "name": "메뉴 소식",
      "numbers": [{ "channel": "x", "metric": "views", "low": 766, "middle": 1270, "high": 2130 }, ...],
      "expected": 20.1,
      "people": [{ "channel": "x", "handle": "person-298", "chance": 0.54, "why": "often" }, ...],
      "unknown": ["passing on", "becoming a customer"]
    },
    {
      "name": "러닝 모임",
      "numbers": [{ "channel": "x", "metric": "views", "low": 343, "middle": 573, "high": 955 }, ...],
      "expected": 13.3,
      ...
    }
  ]
}
```

`expected`는 이름을 아는 사람 중 반응할 사람 수, `low`에서 `high`는 80% 범위다. 자기
데이터는 [원본 형식](docs/raw-format.md)에 맞춘 파일로 넣는다.

| 명령 | 하는 일 |
|---|---|
| `compare <초안> <데이터...>` | 초안마다 누가 움직이고 숫자가 얼마나 되나 |
| `score <데이터...>` | 이 데이터에서 얼마나 맞나 |
| `watch <채널/핸들> <데이터...>` | 이 계정과 가까운 순서로 다음에 볼 사람 |
| `market` | 가상 시장 만들기 |

코드에서 쓸 때는 이렇게 한다.

```ts
import { build, compare, estimate, gather, knowable, parseBatch } from "dodona";

const raw = gather(files.map(parseBatch), [{ channel: "x", handle: "acme" }]);
const world = estimate(build(knowable(raw, Date.now())));
const { changes, best } = compare(world, candidates, 24, { channel: "x", metric: "views" });
```

## 얼마나 맞나

**실제 데이터로는 아직 재지 않았다.** 아래는 정답을 아는 가상 시장에서 숨긴 글을 맞힌
결과로, 계산이 제대로 된다는 뜻이지 실제 시장에서 이만큼 맞는다는 뜻이 아니다.

| 숨긴 글 960개 | Dodona | 단순 추측 |
|---|---|---|
| 반응할 사람 적중 | 26% | 14% |
| 조회 오차 | 1.4배 | 1.8배 |
| 같은 계정의 두 글 중 조회가 많은 쪽 | 79% | 50% |

단순 추측은 차례로 평소 자주 반응하는 사람, 그 계정의 평소 숫자, 동전 던지기다.

자기 데이터에서 얼마나 맞는지는 `score`로 잰다. 단순 추측을
이기기 전에는 예측을 근거로 결정하지 않는 것이 좋다.

한 사람이 움직인 뒤 다음 사람에게 퍼지는 것과, 반응이 고객으로 이어지는 것은 아직
예측하지 않는다.

## 문서

- [설계](docs/design.md): 철학, 계산, 바꿀 때마다 확인하는 규칙
- [원본 형식](docs/raw-format.md): 들어오는 데이터의 모양

## 사람 정보

이 저장소에는 수집한 데이터가 없고, 수집기도 없다. 직접 모을 때는 각 채널의 이용약관과
개인정보 법을 지켜야 한다.

## 라이선스

[AGPL-3.0](LICENSE). 고쳐서 서비스로 운영하면 고친 코드도 공개해야 한다.
