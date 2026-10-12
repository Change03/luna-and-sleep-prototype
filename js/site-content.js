// 홈 배너와 카테고리 배너, 문구와 상품 순서를 관리합니다.
window.LUNA_SITE = {
  "version": "content-26fw",
  "promotions": {
    "enabled": true,
    "couponAmountLabel": "0000",
    "productName": "시그니처 구스 차렵이불 2장세트",
    "productImage": "assets/fw26/goose/gallery-01.jpg",
    "productHref": "product.html?id=goose"
  },
  // 공통 로고 파일과 원본 픽셀 크기입니다.
  "brand": {
    "name": "루나앤슬립",
    "logo": {
      "src": "assets/logo-horizontal.jpg",
      "alt": "LUNA AND SLEEP",
      "width": 2327,
      "height": 405
    }
  },
  // 홈 상단 캐러셀입니다. 배너마다 이미지, 설명, 이동 주소를 가집니다.
  "hero": {
    "intervalMs": 6500,
    "slides": [
      {
        "id": "goose",
        "productId": "goose",
        "title": "차콜 침구와 함께하는 휴식",
        "linkLabel": "구스 차렵이불 세트 보기",
        "image": "assets/campaign-detail/goose.webp",
        "alt": "침대에서 책을 읽으며 차콜 구스 이불을 덮은 모습",
        "imageWidth": 540,
        "imageHeight": 720,
        "href": "product.html?id=goose"
      },
      {
        "id": "dual",
        "productId": "dual",
        "title": "듀얼터치 담요의 포근함",
        "linkLabel": "듀얼터치 블랭킷 보기",
        "image": "assets/campaign-detail/dual.webp",
        "alt": "북극곰 무늬 듀얼터치 담요를 안고 있는 모습",
        "imageWidth": 630,
        "imageHeight": 840,
        "href": "product.html?id=dual"
      },
      {
        "id": "sofa-winter",
        "productId": "sofa-winter",
        "title": "소파에 더하는 부드러움",
        "linkLabel": "장모극세사 소파패드 보기",
        "image": "assets/campaign-detail/sofa-winter.webp",
        "alt": "쿠션과 찻잔이 놓인 소파 위 베이지·회색 극세사 패드",
        "imageWidth": 564,
        "imageHeight": 752,
        "href": "product.html?id=sofa-winter"
      },
      {
        "id": "mink",
        "productId": "mink",
        "title": "패턴으로 채우는 침실",
        "linkLabel": "양면 밍크극세사 블랭킷 보기",
        "image": "assets/campaign-detail/mink.webp",
        "alt": "꽃무늬 네이비 밍크 담요를 펼쳐 놓은 침실",
        "imageWidth": 540,
        "imageHeight": 720,
        "href": "product.html?id=mink"
      },
      {
        "id": "goose-teal",
        "productId": "goose",
        "title": "틸그린 구스의 편안함",
        "linkLabel": "틸그린 구스 차렵이불 보기",
        "image": "assets/campaign-detail/goose-teal.webp",
        "alt": "틸그린 구스 이불을 안고 침대에 기대어 있는 모습",
        "imageWidth": 510,
        "imageHeight": 680,
        "href": "product.html?id=goose"
      },
      {
        "id": "mink-folded",
        "productId": "mink",
        "title": "세 가지 패턴의 담요",
        "linkLabel": "밍크 블랭킷 3장세트 보기",
        "image": "assets/campaign-detail/mink-folded.webp",
        "alt": "책과 찻잔 옆에 세 가지 패턴의 담요를 접어 놓은 모습",
        "imageWidth": 570,
        "imageHeight": 760,
        "href": "product.html?id=mink"
      }
    ]
  },
  "homeSeries": [
    {
      "id": "blankets",
      "label": "극세사 담요",
      "title": "같은 담요, 서로 다른 포근함",
      "description": "양면의 촉감, 좋아하는 패턴, 아이를 위한 한 장까지.",
      "href": "products.html?category=blanket",
      "linkLabel": "담요 전체 보기",
      "texture": {
        "image": "assets/fw26/dual/texture-detail.jpg",
        "alt": "밍크터치와 클라우드 극세사 원단을 가까이 본 모습",
        "title": "두 가지 촉감을 한 장에",
        "description": "듀얼터치의 양면 극세사를 가까이 만나보세요.",
        "productId": "dual"
      },
      "products": [
        {
          "id": "dual",
          "tag": "양면의 다른 촉감",
          "note": "밍크터치와 클라우드 극세사를 앞뒤로.",
          "image": "assets/fw26/dual/gallery-05.jpg",
          "alt": "줄무늬 듀얼터치 담요를 소파에 펼치는 모습"
        },
        {
          "id": "mink",
          "tag": "패턴으로 더하는 포근함",
          "note": "플라워·스칸디나비아·뜨왈 디자인의 3장 구성.",
          "image": "assets/fw26/mink/gallery-01.jpg",
          "alt": "침대에 펼친 세 가지 패턴의 양면 밍크극세사 담요"
        },
        {
          "id": "cat-s06-02",
          "tag": "아이를 위한 담요",
          "note": "토끼와 당근 무늬의 아동용 극세사 담요."
        }
      ]
    },
    {
      "id": "bedding",
      "label": "이불·침구",
      "title": "침실을 채우는 따뜻한 한 겹",
      "description": "구스와 극세사, 나의 잠자리에 맞춰 골라보세요.",
      "href": "products.html?group=bedding",
      "linkLabel": "이불·침구 전체 보기",
      "products": [
        {
          "id": "goose",
          "tag": "구스 차렵이불",
          "note": "차콜그레이 한 장에 취향에 맞는 컬러 한 장.",
          "image": "assets/fw26/goose/gallery-01.jpg",
          "alt": "모카베이지와 차콜그레이 구스 이불로 꾸민 침실"
        },
        {
          "id": "microfiber",
          "tag": "극세사 차렵이불",
          "note": "스트라이프 패턴과 부드러운 극세사 원단."
        }
      ]
    },
    {
      "id": "sofa",
      "label": "소파패드",
      "title": "거실에도 포근함을 더하세요",
      "description": "소파 위 한 장으로 달라지는 우리 집의 분위기.",
      "href": "products.html?category=sofa",
      "linkLabel": "소파패드 전체 보기",
      "products": [
        {
          "id": "sofa-winter",
          "tag": "장모극세사",
          "note": "소파패드 두 장과 다용도 멀티매트 한 장.",
          "image": "assets/fw26/sofa-winter/gallery-03.jpg",
          "alt": "소파와 바닥을 함께 꾸민 회색 장모극세사 패드"
        },
        {
          "id": "cat-s09-04",
          "tag": "코튼 와플",
          "note": "와플 조직으로 표현한 소파 위의 편안함."
        }
      ]
    }
  ],
  "productRail": {
    "intervalMs": 0
  },
  // 상품 목록의 종류에 따라 상단에 보여줄 배너와 제목입니다.
  "categoryHeroes": {
    "all": {
      "title": "전체상품",
      "eyebrow": "ALL COLLECTIONS",
      "description": "침실에서 거실까지, 일상의 편안함을 채우는 선택.",
      "image": "assets/brand-living.webp",
      "mobileImage": null,
      "alt": "햇살이 드는 편안한 거실",
      "position": "center 55%"
    },
    "sleep": {
      "title": "Sleep",
      "eyebrow": "A GOOD NIGHT",
      "description": "이불부터 베개까지, 하루의 끝을 포근하게.",
      "image": "assets/fw26/goose/banner-wide.jpg",
      "mobileImage": null,
      "alt": "시그니처 구스 차렵이불 2장세트",
      "position": "center",
      "fit": "contain"
    },
    "bedding": {
      "title": "이불·침구",
      "eyebrow": "FOR YOUR BEDROOM",
      "description": "차곡차곡 더하는 포근함, 매일의 잠자리를 위해.",
      "image": "assets/fw26/goose/banner-wide.jpg",
      "mobileImage": null,
      "alt": "시그니처 구스 차렵이불 2장세트",
      "position": "center",
      "fit": "contain"
    },
    "pillow": {
      "title": "베개",
      "eyebrow": "REST YOUR HEAD",
      "description": "편안한 밤을 위한 베개와 베개커버.",
      "image": "assets/fw26/pillow/banner-wide.jpg",
      "mobileImage": null,
      "alt": "취향대로 골라 베는 맞춤 베개 10종",
      "position": "center",
      "fit": "contain"
    },
    "pad": {
      "title": "침대패드",
      "eyebrow": "LAYER YOUR COMFORT",
      "description": "잠자리에 부드럽게 더하는 한 겹.",
      "image": "assets/catalog/cat-s07-02.webp",
      "mobileImage": null,
      "alt": "차곡차곡 쌓인 워싱 침대패드",
      "position": "center 55%"
    },
    "mattress": {
      "title": "매트리스",
      "eyebrow": "A PLACE TO REST",
      "description": "휴식이 시작되는 자리.",
      "image": "assets/mattress-air.webp",
      "mobileImage": null,
      "alt": "밝은 침실의 매트리스",
      "position": "center 55%"
    },
    "living": {
      "title": "Living",
      "eyebrow": "EVERYDAY LIVING",
      "description": "함께 머무는 공간에 편안함을 더하세요.",
      "image": "assets/brand-living.webp",
      "mobileImage": null,
      "alt": "포근한 소품과 소파가 놓인 거실",
      "position": "center 55%"
    },
    "sofa": {
      "title": "소파패드",
      "eyebrow": "A SOFTER LIVING ROOM",
      "description": "머무는 자리를 포근하게 감싸는 한 겹.",
      "image": "assets/fw26/sofa-winter/banner-wide.jpg",
      "mobileImage": null,
      "alt": "장모극세사 소파패드 1+1",
      "position": "center",
      "fit": "contain"
    },
    "blanket": {
      "title": "담요",
      "eyebrow": "WRAP YOUR EVERYDAY",
      "description": "가볍게 덮고, 오래 머무는 포근함.",
      "image": "assets/fw26/dual/banner-wide.jpg",
      "mobileImage": null,
      "alt": "프리미엄 듀얼터치 극세사 블랭킷 3종",
      "position": "center",
      "fit": "contain"
    },
    "rug": {
      "title": "카페트·매트",
      "eyebrow": "COMFORT UNDERFOOT",
      "description": "발끝부터 달라지는 우리 집의 온기.",
      "image": "assets/catalog/cat-s10-01.webp",
      "mobileImage": null,
      "alt": "소파 앞에 놓인 워싱 카페트",
      "position": "center 72%"
    },
    "lifestyle": {
      "title": "생활소품",
      "eyebrow": "LITTLE THINGS, EVERY DAY",
      "description": "일상에 자연스럽게 스며드는 작은 편안함.",
      "image": "assets/catalog/cat-s11-01.webp",
      "mobileImage": null,
      "alt": "쿠션을 더한 거실",
      "position": "center 55%"
    },
    "cooling": {
      "title": "여름 냉감",
      "eyebrow": "SUMMER COMFORT",
      "description": "산뜻한 여름의 쉼을 위한 냉감 컬렉션.",
      "image": "assets/cooling-detail.webp",
      "mobileImage": null,
      "alt": "푸른 냉감 침구",
      "position": "center 55%"
    },
    "winter": {
      "title": "겨울 극세사",
      "eyebrow": "WINTER TEXTURES",
      "description": "부드러운 감촉으로 채우는 포근한 계절.",
      "image": "assets/fw26/mink/banner-wide.jpg",
      "mobileImage": null,
      "alt": "양면 밍크극세사 블랭킷 3장세트",
      "position": "center",
      "fit": "contain"
    },
    "fw": {
      "title": "26FW",
      "eyebrow": "A WARMER SEASON",
      "description": "침실부터 거실까지, 새 계절의 포근함을 만나보세요.",
      "image": "assets/fw26/goose/banner-wide.jpg",
      "mobileImage": null,
      "alt": "시그니처 구스 차렵이불 2장세트",
      "position": "center",
      "fit": "contain"
    },
    "best": {
      "title": "BEST",
      "eyebrow": "SEASONAL PICKS",
      "description": "포근한 계절을 위한 추천 상품.",
      "image": "assets/fw26/dual/banner-wide.jpg",
      "mobileImage": null,
      "alt": "프리미엄 듀얼터치 극세사 블랭킷 3종",
      "position": "center",
      "note": "판매 순위가 아닌 시즌 추천 상품입니다.",
      "fit": "contain"
    },
    "homeshopping": {
      "title": "홈쇼핑",
      "eyebrow": "ON AIR COLLECTION",
      "description": "홈쇼핑으로 소개한 침구와 리빙 컬렉션.",
      "image": "assets/sofa-cotton.webp",
      "mobileImage": null,
      "alt": "거실 소파 위에 놓인 패드",
      "position": "center 55%",
      "note": "카탈로그의 홈쇼핑 판매 표기 상품을 모았습니다. 방송 일정과 판매 구성은 별도 안내 예정입니다."
    }
  },
  "categoryTiles": [
    {
      "key": "bedding",
      "title": "이불·침구",
      "eyebrow": "FOR YOUR BEDROOM",
      "description": "차곡차곡 더하는 포근함, 매일의 잠자리를 위해.",
      "image": "assets/fw26/goose/gallery-01.jpg",
      "mobileImage": null,
      "alt": "시그니처 구스 차렵이불 2장세트",
      "position": "center 55%",
      "href": "products.html?group=bedding"
    },
    {
      "key": "sofa",
      "title": "소파패드",
      "eyebrow": "A SOFTER LIVING ROOM",
      "description": "머무는 자리를 포근하게 감싸는 한 겹.",
      "image": "assets/fw26/sofa-winter/gallery-01.jpg",
      "mobileImage": null,
      "alt": "장모극세사 소파패드 1+1",
      "position": "center 62%",
      "href": "products.html?category=sofa"
    },
    {
      "key": "blanket",
      "title": "담요",
      "eyebrow": "WRAP YOUR EVERYDAY",
      "description": "가볍게 덮고, 오래 머무는 포근함.",
      "image": "assets/fw26/dual/gallery-01.jpg",
      "mobileImage": null,
      "alt": "프리미엄 듀얼터치 극세사 블랭킷 3종",
      "position": "center 55%",
      "href": "products.html?category=blanket"
    },
    {
      "key": "rug",
      "title": "카페트·매트",
      "eyebrow": "COMFORT UNDERFOOT",
      "description": "발끝부터 달라지는 우리 집의 온기.",
      "image": "assets/catalog/cat-s10-01.webp",
      "mobileImage": null,
      "alt": "소파 앞에 놓인 워싱 카페트",
      "position": "center 72%",
      "href": "products.html?category=rug"
    }
  ],
  // 상품 ID를 이 순서대로 홈 추천 목록에 표시합니다.
  "materialTiles": [
    {
      "id": "cotton",
      "title": "순면",
      "english": "COTTON",
      "image": "assets/catalog/cat-s07-04.webp",
      "alt": "고밀도 워싱 순면 패드",
      "href": "products.html?material=cotton"
    },
    {
      "id": "microfiber",
      "title": "극세사",
      "english": "MICROFIBER",
      "image": "assets/fw26/dual/texture-detail.jpg",
      "alt": "듀얼터치 담요의 부드러운 극세사 원단",
      "href": "products.html?material=microfiber"
    },
    {
      "id": "cooling",
      "title": "냉감",
      "english": "COOLING",
      "image": "assets/catalog/cat-s04-01.webp",
      "alt": "냉감 패드와 베개커버",
      "href": "products.html?material=cooling"
    }
  ],
  "bestProductIds": [
    "goose",
    "dual",
    "sofa-winter",
    "mink",
    "microfiber",
    "cat-s05-05",
    "cat-s09-03",
    "cat-s10-02"
  ],
  "colorPreviews": {}
};
