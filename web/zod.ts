import { z } from "zod";

// zod は速くするために new Function を試すが、このページの CSP では使えない。
// テーマの定義が読み込まれるより先に、使わない設定にする
z.config({ jitless: true });
