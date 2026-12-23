# 원본 형식

Dodona에 들어오는 모든 원본은 이 형식의 JSON 파일 하나다. 수집기가 모은 시장
데이터도, 회사가 내는 고객 데이터도 같은 형식, 같은 길로 들어온다.

```json
{
  "source": "x_search",
  "method": "키워드 검색, 매시간",
  "posts": [
    {
      "key": "p1", "ref": "1871", "author": { "channel": "x", "handle": "acme" },
      "observed_at": "2026-12-20T10:00:00Z",
      "content": {
        "posted_at": "2026-12-20T09:00:00Z", "text": "새 메뉴가 나왔습니다", "format": "text",
        "reply_to": null, "quote_of": null
      }
    },
    {
      "key": "p2", "ref": "1902", "author": { "channel": "x", "handle": "mina" },
      "observed_at": "2026-12-20T10:00:00Z",
      "content": {
        "posted_at": "2026-12-20T09:20:00Z", "text": "언제부터 먹을 수 있어요?", "format": "text",
        "reply_to": "p1", "quote_of": null
      }
    },
    {
      "key": "p3", "ref": "1650", "author": { "channel": "x", "handle": "joon" },
      "observed_at": "2026-12-20T10:00:00Z",
      "content": null
    }
  ],
  "interactions": [
    {
      "actor": { "channel": "x", "handle": "joon" }, "kind": "like",
      "target": { "post": "p1" }, "via": null,
      "at": null, "observed_at": "2026-12-20T10:00:00Z"
    },
    {
      "actor": { "channel": "x", "handle": "mina" }, "kind": "same_as",
      "target": { "account": { "channel": "threads", "handle": "mina.kr" } }, "via": null,
      "at": null, "observed_at": "2026-12-20T10:00:00Z"
    },
    {
      "actor": { "channel": "acme-app", "handle": "u_102" }, "kind": "purchase",
      "target": { "product": "menu-1" }, "via": "p1",
      "at": "2026-12-20T09:40:00Z", "observed_at": "2026-12-20T09:40:00Z"
    }
  ],
  "observations": [
    {
      "target": { "post": "p1" }, "metric": "views", "value": 1200,
      "observed_at": "2026-12-20T10:00:00Z"
    },
    {
      "target": { "account": { "channel": "x", "handle": "acme" } }, "metric": "followers", "value": 830,
      "observed_at": "2026-12-20T10:00:00Z"
    }
  ]
}
```

## 규칙

- **본 것만 적는다.** 추측한 값, 요약, 라벨을 넣지 않는다. 화면에 `1.2만`처럼
  줄여 보이는 숫자는 정확한 값이 아니므로 넣지 않는다.
- **항목은 빠짐없이 적는다.** 없거나 못 본 것은 `null`이다. `traits`만 생략할 수 있다.
- **0은 0을 본 것이다.** 숫자를 못 봤으면 그 줄을 넣지 않는다. 글의 숫자에 음수는 없다.
- **본 것은 무엇이든 적을 수 있다.** 정해진 항목에 없는 것도 아래 "무엇이든"의 자리에 적는다.
- `observed_at`은 수집기가 실제로 본 시각이다.
- 시각은 시간대가 있는 ISO 8601이다.
- 핸들은 채널이 같은 계정으로 보는 한 가지 표기로 쓴다. Dodona는 적힌 그대로
  비교한다.
- 한 파일에 같은 글, 같은 행동, 같은 순간의 같은 숫자를 두 번 적지 않는다.

## 글

글은 **글쓴이와 글 번호**로만 구분한다. 비슷한 시각이나 내용으로 같은 글이라고
짐작하지 않는다.

| 항목 | 뜻 |
|---|---|
| `key` | 이 파일 안에서 글을 가리키는 이름. 파일 밖에서는 뜻이 없다 |
| `ref` | 채널의 글 번호. 오프라인 행동이면 회사가 붙인 번호 |
| `content` | 글을 직접 읽었으면 그 내용. 번호만 알면 `null` |
| `text` | 본문 원문 그대로. 글자가 없는 이미지 글은 `""` |
| `format` | text, image, video 등 본 그대로 |
| `traits` | 글에 대해 더 아는 것. 아래 "무엇이든" |
| `reply_to`, `quote_of` | 원래 글의 `key`. 원래 글도 이 파일에 있어야 한다 |

- 답글과 인용도 글이다. `interactions`에 적지 않는다.
- 원래 글을 읽지 못했으면 `content`를 `null`로 적는다. 나중에 읽으면 그때 채워지고,
  그 전 시점의 월드에는 내용이 나타나지 않는다.
- 이미 넣은 글을 다시 보면 같은 번호로 다시 적고 새 숫자를 붙인다. 내용은 처음
  읽은 것이 남는다.

## 행동과 숫자

| 항목 | 뜻 |
|---|---|
| `kind` | 무엇을 했나. like, repost, angry, follow, mention 등 채널이 부르는 이름. 제품에 한 일의 이름은 회사가 정한다. 종류마다 따로 배우므로 다른 일은 다른 이름으로, 같은 일은 늘 같은 이름으로 적는다 |
| `same_as` | `kind`의 하나. 본인이 다른 계정도 자기라고 밝혔다. 짐작으로 적지 않는다 |
| `target` | 글, 계정, 제품 중 하나. 팔로우와 언급은 계정에 한 일이고, 관계로 읽는다. 제품은 회사가 부르는 이름 |
| `via` | 이 일이 일어난 글, 또는 거쳐 온 글 |
| `at` | 그 일이 있었던 시각 |
| `metric` | views, likes 등 채널이 부르는 이름 |

- 같은 사람이 같은 대상에 같은 시각에 한 같은 일은 하나다.
- 고객은 회사 서비스를 채널로, 회사 안의 번호를 핸들로 적는다. 이름, 이메일,
  금액이 들어갈 자리는 없다.

## 무엇이든

이름은 마음대로 정한다. 값은 숫자나 낱말이다. 적힌 것은 하나하나 변수가 되고, 중요한지는
데이터가 정한다([설계](design.md#무엇이-변수가-되나)).

| 무엇에 대해 | 자리 | 예 |
|---|---|---|
| 글 | `content.traits` | `{ "topic": "launch", "price": 4500, "seconds": 32 }` |
| 계정 | `observations`, `target`이 계정 | `followers` 830, `country` "kr", `plan` "pro" |
| 바깥 세상 | `observations`, `target`이 `{ "world": true }` | `weather` "rain", `btc_usd` 98200 |

- 글의 `traits`에는 **사람들이 보기 전에 이미 정해져 있던 것만** 적는다. 조회처럼 나중에
  생기는 것은 `observations`에 적는다.
- 계정과 바깥 세상은 달라질 수 있으므로 볼 때마다 다시 적는다. **글마다 그 글이 올라오기 전에
  본 값만 쓰인다.** 글이 뜬 뒤에 늘어난 팔로워를 글이 뜬 까닭으로 배우지 않기 위해서다. 그래서
  한 번도 본 적 없는 계정은 되도록 일찍, 그 뒤로는 자주 본다.
- 글의 `traits`와 계정에 같은 이름을 쓰면, 둘이 같은지도 변수가 된다. 글의 `country`와
  계정의 `country`가 그렇다.
- 글이 놓인 자리는 `surface`, 든 돈은 `cost`로 적는다. 돈을 들이지 않은 글에는 `cost`를 적지
  않는다. 초안에서도 같은 이름으로 묻는다.
- 같은 뜻에는 늘 같은 이름과 같은 단위를 쓴다.

## 넣기

파일은 몇 개든, 어떤 순서로든 넣을 수 있고 결과가 같다. 같은 파일을 두 번 넣어도 한 번
넣은 것과 같다. 형식에 맞지 않으면 어디가 틀렸는지 말하고 멈춘다.

```bash
node dist/cli.js score 첫째날.batch.json 둘째날.batch.json
```
