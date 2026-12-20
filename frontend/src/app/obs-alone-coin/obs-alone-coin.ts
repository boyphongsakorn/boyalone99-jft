import { Component } from '@angular/core';

type MethodIcon = 'points' | 'twitch' | 'youtube' | 'sub' | 'boost' | 'lfg';

interface CoinMethod {
  readonly icon: MethodIcon;
  readonly title: string;
  readonly desc: string;
  readonly reward: string;
  readonly unit: string;
  readonly tone: 'peach' | 'mint' | 'gold' | 'lilac';
}

@Component({
  selector: 'app-obs-alone-coin',
  templateUrl: './obs-alone-coin.html',
  styleUrl: './obs-alone-coin.css',
  host: {
    class: 'obs-coin-host',
  },
})
export class ObsAloneCoin {
  protected readonly methods: readonly CoinMethod[] = [
    {
      icon: 'points',
      title: 'แลก Channel Points',
      desc: 'แลก 1000 Channel Points ใน Twitch Chat ขณะไลฟ์ · ไม่จำกัด',
      reward: '+100',
      unit: 'AC',
      tone: 'peach',
    },
    {
      icon: 'twitch',
      title: 'ติดตาม Twitch',
      desc: 'กดติดตามช่อง BoyAlone99 · ครั้งเดียว',
      reward: '+100',
      unit: 'AC',
      tone: 'mint',
    },
    {
      icon: 'youtube',
      title: 'ติดตาม YouTube',
      desc: 'กด Subscribe ช่อง BoyAlone99 · ครั้งเดียว',
      reward: '+100',
      unit: 'AC',
      tone: 'peach',
    },
    {
      icon: 'sub',
      title: 'สมัครสมาชิก Twitch',
      desc: 'ซับช่องด้วย Twitch Prime หรือบัตรเครดิต · ทุกเดือน',
      reward: '+200',
      unit: 'AC / เดือน',
      tone: 'gold',
    },
    {
      icon: 'boost',
      title: 'บูสต์ Discord',
      desc: 'บูสต์เซิร์ฟเวอร์ Discord ของชุมชน · ครั้งเดียว',
      reward: '+150',
      unit: 'AC',
      tone: 'lilac',
    },
    {
      icon: 'lfg',
      title: 'รับยศ LFG',
      desc: 'รับยศ LFG ใน Discord ของ BoyAlone99 · ครั้งเดียว',
      reward: '+100',
      unit: 'AC',
      tone: 'gold',
    },
  ];
}
