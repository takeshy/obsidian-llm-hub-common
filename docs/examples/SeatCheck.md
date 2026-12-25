# 空席を確認する

`Seats.md` を保管庫の `Knowledge/Seats.md` に置き、このノートをワークフローとして実行します。
空席数に 2、0、不明のいずれかを選ぶと、判定理由か追加の質問が表示されます。選択を外した場合も不明として扱います。外部 API は使いません。

```workflow
name: 空席を確認する
nodes:
  - id: choose
    type: dialog
    title: イベントの空席
    message: 空席数を選んでください。
    options: "2,0,不明"
    defaults: '{"selected":["2"]}'
    saveTo: choice
  - id: empty
    type: if
    condition: "{{choice.selected}} == []"
    trueNext: omit
    falseNext: missing
  - id: missing
    type: if
    condition: "{{choice.selected[0]}} == 不明"
    trueNext: omit
    falseNext: count
  - id: omit
    type: variable
    name: values
    value: "{}"
    next: check
  - id: count
    type: variable
    name: values
    value: '{"seatsLeft":{{choice.selected[0]}}}'
  - id: check
    type: ontology
    path: Knowledge/Seats.md
    individual: event
    concepts: HasSeats
    facts: '{"individuals":{"event":{"types":["Event"],"values":{{values}}}}}'
    saveTo: verdict
    branches:
      entailed: available
      refuted: full
      unknown: ask
  - id: available
    type: dialog
    title: 空席あり
    message: "{{verdict.explanation}}"
    next: end
  - id: full
    type: dialog
    title: 満席
    message: "{{verdict.explanation}}"
    next: end
  - id: ask
    type: dialog
    title: 要確認
    message: "{{verdict.nextQuestion.question}}"
    next: end
```
