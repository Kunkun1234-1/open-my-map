// Event dates and image dates are intentionally independent. The two coordinates
// in each annotation are percentages of the whole, uncropped source image.
export const sources = {
  archives: 'https://www.szdag.gov.cn/dawh/tqssn/content/post_930259.html',
  engineer: 'https://www.szzx.gov.cn/szzx/zxzt/szkss/content/post_1239091.html',
  hotel: 'https://www.szdag.gov.cn/dawh/tqssn/content/post_930260.html',
  street: 'https://www.sznews.com/news/content/2019-07/02/content_22226811.htm',
  photos: 'https://www.dutenews.com/n/article/8991822',
  park: 'https://www.sz.gov.cn/szstory/202302/content/post_10443223.html',
  report: 'https://www.sz.gov.cn/zfgb/1993/gb41/content/post_10085272.html',
  completed: 'https://www.sz.gov.cn/zfgb/1994/gb51/content/post_10090795.html',
  works: 'https://www.dutenews.com/n/article/881857?client=1&from=app',
};

export function historyRecords(lang) {
  const t = (zh, en) => lang === 'en' ? en : zh;
  const press = t('深圳报业集团资料图 · 晶报', 'Shenzhen Press Group · Jing Bao');
  const archive = t('深圳市档案馆', 'Shenzhen Archives');
  const mark = (x, y, zh, en, note, translation) => ({ x, y, name: t(zh, en), note: t(note, translation) });
  return [
    {
      year: 1980, place: t('蔡屋围', 'Caiwuwei'), icon: 'car', at: [114.10275, 22.544128],
      title: t('第一段柏油路通了', 'The first asphalt stretch'),
      history: t('1979 年，工人沿着 107 国道的旧路基开工。次年，从蔡屋围到上步工业区的 2.1 公里铺上了柏油，路面宽 7 米，刚够两辆车交会。', 'Work began in 1979 on the old National Highway 107. By 1980, a 2.1 km stretch from Caiwuwei to the Shangbu industrial area had a seven-metre asphalt surface, just wide enough for two vehicles to pass.'),
      source: sources.engineer, sourceName: t('深圳市政协 · 设计师蔡明口述', 'Shenzhen CPPCC · Cai Ming’s oral history'),
      image: 'history-cai', date: '1981', caption: t('深南路蔡屋围段', 'Shennan Road at Caiwuwei'), credit: press, photoSource: sources.photos,
      marks: [
        mark(72, 62, '路上的牛群', 'Cattle', '几头牛横过路面，牵牛人走在车前。拍下这一幕时，首段柏油路才通车一年。', 'Cattle and a herder cross in front of traffic in the year after the first section opened.'),
        mark(47, 34, '迎面的货车', 'Oncoming lorry', '顺着货车往远处看，路边还是一排低矮的房子。翻到 1995 年，可以再看一次蔡屋围。', 'Low buildings line the road behind the lorry. Return to Caiwuwei in 1995 to see the skyline change.'),
      ],
    },
    {
      year: 1982, place: t('上步', 'Shangbu'), icon: 'factory', at: [114.09122, 22.543398],
      title: t('深南路开始拓宽', 'Making room for a wider road'),
      history: t('2 月，市政府办公厅发出拆迁通知，深南大道列在改扩建道路之中。上步村旁，房屋、工地和分隔开的车道已经挤在同一幅画面里。', 'A February municipal notice named Shennan among the roads to be widened. Beside Shangbu village, low houses, building sites and divided lanes shared the same view.'),
      source: sources.archives, sourceName: archive,
      image: 'history-shangbu', date: '1982', caption: t('深南中路，左侧为上步村', 'Shennan Middle Road, Shangbu village at left'),
      credit: t('刘廷芳供图 · 深圳新闻网', 'Courtesy of Liu Tingfang · Shenzhen News'), photoSource: sources.street,
      document: { url: '/images/about/history-notice.webp', caption: t('1982 年 2 月 · 拆迁通知，深圳市档案馆藏', 'February 1982 · Municipal notice, Shenzhen Archives') },
      marks: [
        mark(22, 64, '村屋', 'Village houses', '左下角的坡屋顶沿路排开，隔着树能看见成排的楼房。', 'Pitched roofs line the road at lower left. Rows of taller blocks appear behind the trees.'),
        mark(82, 29, '塔吊', 'Tower crane', '右上方的塔吊伸到还没封顶的建筑上方，街道两侧的高度已拉开差距。', 'The crane above the unfinished tower shows how differently the two sides of the road were developing.'),
      ],
    },
    {
      year: 1985, place: t('上海宾馆', 'Shanghai Hotel'), icon: 'hotel', at: [114.0768369, 22.5438663],
      title: t('城里和城外有了分界', 'A landmark at the edge of town'),
      history: t('10 月 28 日，深南中路的上海宾馆开业。对从西边进城的人来说，看到这幢 12 层的楼，就知道市区到了。再过几年，西段扩建也会从这里向南头延伸。', 'Shanghai Hotel opened on 28 October. Travellers approaching from the west knew they had reached town when they saw its twelve storeys. The next expansion would lead west from here towards Nantou.'),
      source: sources.hotel, sourceName: archive,
      image: 'history-hotel', date: '1984', caption: t('开业前一年的上海宾馆', 'Shanghai Hotel a year before opening'), credit: press, photoSource: sources.photos,
      marks: [
        mark(20, 37, '弧形楼面', 'Curved façade', '弧形楼体外还包着脚手架。照片记录的是工地，宾馆次年才开门迎客。', 'Scaffolding still wraps the curved façade. Guests arrived a year after this picture was taken.'),
        mark(85, 68, '沿路的客车', 'Bus', '从右侧客车沿白线望向远处，可以看清楼房集中在公路的一侧。', 'Follow the white line past the bus to see buildings concentrated along one side of the road.'),
      ],
    },
    {
      year: 1987, place: t('广深铁路桥', 'Rail crossing'), icon: 'train', at: [114.1104, 22.545444],
      title: t('火车走上面，汽车走下面', 'Trains above, traffic below'),
      history: t('广深铁路一度把路拦腰截断。铁路架高后，汽车从桥下直穿。1 月 27 日，新秀立交到上海宾馆的 6.8 公里连成一线，深圳人叫它“十里长街”。', 'The railway used to interrupt the road. Raising the tracks allowed traffic to pass below. On 27 January, 6.8 km between Xinxiu Interchange and Shanghai Hotel opened as a continuous street nicknamed “Ten Li Long Street”.'),
      source: sources.street, sourceName: t('深圳新闻网 · 深南大道通车纪事', 'Shenzhen News · The road opens'),
      image: 'history-east', date: '1987', caption: t('广深铁路跨过深南路', 'The railway crosses Shennan Road'), credit: press, photoSource: sources.photos,
      marks: [
        mark(59, 55, '高架上的列车', 'Train on the viaduct', '黑白相间的车厢横穿画面。顺着桥墩向下看，铁轨和路面已经分成上下两层。', 'The train spans the frame. Follow the piers down to see how railway and road occupy different levels.'),
        mark(40, 77, '桥下的公共汽车', 'Buses below', '几辆公共汽车正在桥下穿行。车流从此不用再停下来等火车通过。', 'Buses pass underneath. Road traffic no longer had to wait for trains.'),
      ],
    },
    {
      year: 1989, place: t('锦绣中华', 'Splendid China'), icon: 'pagoda', at: [113.983901, 22.533737],
      title: t('半幅路面成了停车场', 'Half the road became a car park'),
      history: t('9 月，锦绣中华微缩景区在深圳湾畔开园。当年国庆，每天有三万多名游客涌来，景区附近的深南大道临时腾出一半车道停放车辆。', 'Splendid China opened beside Shenzhen Bay in September. More than 30,000 visitors arrived each day during the National Day holiday. Half of the nearby lanes were temporarily given over to parking.'),
      source: sources.park, sourceName: t('深圳政府在线 · 深圳故事', 'Shenzhen Government · Shenzhen Stories'),
      image: 'history-splendid', date: '1989', caption: t('锦绣中华微缩景区开幕典礼', 'Opening ceremony of Splendid China'),
      credit: t('锦绣中华民俗村 · 深圳政府在线', 'Splendid China Folk Village · Shenzhen Government'), photoSource: sources.park,
      marks: [
        mark(55, 13, '开幕横幅', 'Opening banner', '屋檐上的横幅写着“锦绣中华微缩景区开幕典礼”，留下了当年的景区名称。', 'The banner above the gate preserves the original name of the miniature park.'),
        mark(26, 73, '典礼现场', 'Crowd at the gate', '镜头前的人群正围着台阶。临时停车的记载出自当年国庆客流资料，照片拍的是开幕式。', 'The photo shows spectators at the ceremony. The parking account describes the subsequent holiday crowds.'),
      ],
    },
    {
      year: 1992, place: t('华侨城', 'OCT'), icon: 'bridge', at: [113.9779, 22.536573],
      title: t('西段扩建动工', 'Work begins on the western section'),
      history: t('1991 年深圳决定再次扩建深南路，次年西段开工。从上海宾馆向西，工程要把华侨城、深圳大学、科技园和南头古城串在一条干道上。图中是动工九年前的华侨城。', 'The city decided to widen the road in 1991. Work began the next year to link Shanghai Hotel with OCT, Shenzhen University, the science park and Nantou. This view of OCT predates construction by nine years.'),
      source: sources.engineer, sourceName: t('深圳市政协 · 设计师蔡明口述', 'Shenzhen CPPCC · Cai Ming’s oral history'),
      image: 'history-oct', date: '1983', caption: t('西段扩建前的华侨城一带', 'The OCT area before the widening'), credit: press, photoSource: sources.photos,
      marks: [
        mark(46, 69, '骑车人', 'Cyclist', '用骑车人的身影作参照，就能看出这段旧路的尺度。', 'The cyclist gives a sense of the old road’s width.'),
        mark(78, 48, '山脚与路肩', 'Hillside', '公路从山脚拐过去，路肩直接接着裸露的土地。', 'The road bends around the hillside, with bare ground right up to its edge.'),
      ],
    },
    {
      year: 1993, place: t('南头古城', 'Nantou'), icon: 'flag', at: [113.91569, 22.54487],
      title: t('从南头到新洲河，西段先通车', 'From Nantou to the Xinzhou River'),
      history: t('4 月 19 日的市政府报告写道，南头至新洲河段已竣工通车，福田段完成过半。次年的政府工作报告确认，深南大道拓宽工程已按期完成。', 'On 19 April, the city reported traffic flowing from Nantou to the Xinzhou River and work more than halfway through in Futian. The following year’s report confirmed completion of the widening.'),
      source: sources.report, sourceName: t('深圳市政府公报 · 1993 年第 5 期', 'Shenzhen Gazette · 1993, No. 5'),
      image: 'history-construction', date: t('拍摄年份未注明', 'Undated'), caption: t('建设中的深南大道，具体路段未注明', 'Building Shennan Boulevard, section unspecified'),
      credit: t('许光明摄 · 深圳特区报', 'Xu Guangming · Shenzhen Special Zone Daily'), photoSource: sources.works,
      marks: [
        mark(49, 78, '路面标线', 'Markings', '近处路面留着几道交错的线，旁边是已经画好的白色车道线。', 'Faint intersecting marks sit beside the finished white lane markings.'),
        mark(79, 45, '通行车辆', 'Traffic', '成排的汽车从画面右侧经过。照片提供施工期的街景，通车范围以政府报告为据。', 'Cars pass on the right. The report supplies the extent open to traffic, while the photograph illustrates construction.'),
      ],
    },
    {
      year: 1995, place: t('地王大厦', 'Diwang Tower'), icon: 'building', at: [114.1055232, 22.5453417],
      title: t('回到蔡屋围，地王大厦封顶', 'Back in Caiwuwei, a tower tops out'),
      history: t('1995 年 6 月，地王大厦主楼在蔡屋围封顶。回看 1981 年，牛群走过低矮的村屋。十四年后，同一片街区已经竖起了 69 层的高楼。', 'Diwang Tower topped out in Caiwuwei in June 1995. Fourteen years after cattle crossed the road beside low houses, the district had a 69-storey tower.'),
      source: sources.photos, sourceName: t('晶报 · 一条路与一座城的共生史', 'Jing Bao · A road and a city'),
      image: 'history-west', date: '1995', caption: t('深南大道街景', 'Street view along Shennan Boulevard'), credit: press, photoSource: sources.photos,
      marks: [
        mark(63, 22, '远处的天际线', 'Skyline', '近处两排楼房之间，还能看到更远处的高楼轮廓。这张街景与 1981 年照片的机位不同。', 'Taller buildings rise behind those beside the road. The 1981 and 1995 views were taken from different positions.'),
        mark(45, 89, '斑马线', 'Crossings', '路口画出了宽阔的斑马线，公交车和小汽车分道驶向远处。', 'Wide crossings span the junction. Cars and buses follow marked lanes into the distance.'),
      ],
    },
  ];
}
