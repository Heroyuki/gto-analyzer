# packages/domain

AWS／UIに依存しない局面・計算を配置する。現在は学習画面の`spot`と、リバー限定のCFRソルバー`solver`を実装。

- bb小数3桁を整数単位へ変換し、ベット率との積はBigIntで演算。
- 実効ベットを0.001 bb単位で切り捨て、実効スタックで打切り。SPR・必要勝率は表示用比率。
- 役分類、戦略条件照合、有効な戦略だけの書出し。

`solver`は2人・リバー・レーキなし・チップEVの均衡をCFR+で近似する。範囲と検証は[SOLVE-001](../../docs/specs/SOLVE-001-river-cfr.md)、実行は `npm run solve:river -- --help`。

履歴チップの局面再構成・MTT解析・ターン以前のGTO計算は未実装。学習用bbを履歴の最小チップ単位とみなさない。
