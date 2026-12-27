import type {Book, BookContent} from '../types/book';
import coverKalila from '../assets/images/cover_kalila_wa_dimna_1798369719030.jpg';
import coverHayy from '../assets/images/cover_hayy_ibn_yaqzan_1798369719446.jpg';
import coverSherlock from '../assets/images/cover_sherlock_holmes_1798369720445.jpg';
import coverMeditations from '../assets/images/cover_meditations_1798369720617.jpg';

export interface StarterBookBundle {
  book: Book;
  content: BookContent;
}

export const STARTER_BOOKS: StarterBookBundle[] = [
  {
    book: {
      id: 'starter-kalila-wa-dimna',
      title: 'كليلة ودمنة',
      author: 'عبد الله بن المقفع',
      language: 'ar',
      direction: 'rtl',
      coverUrl: coverKalila,
      coverAccent: '#1E3252',
      category: 'أدب عربي كلاسيكي',
      shelf: 'أدب وروايات',
      status: 'reading',
      source: 'starter',
      description: 'مجموعة خالدة من الحكايات الفلسفية والأمثال الحكيمة على ألسنة الحيوانات، ترجمها وصاغها بأسلوب بديع عبد الله بن المقفع.',
      addedAt: Date.now() - 86400000 * 3,
      lastReadAt: Date.now() - 3600000 * 2,
      currentPage: 1,
      totalPages: 12,
      currentChapterIndex: 0,
      currentChapterTitle: 'مقدمة الكتاب وفضل الحكمة',
      charOffset: 620,
      progressPercent: 17,
      readingSeconds: 420,
      bookmarks: [
        {
          id: 'bm-starter-1',
          pageIndex: 1,
          chapterTitle: 'مقدمة الكتاب وفضل الحكمة',
          excerpt: 'ينبغي للناظر في كتابنا هذا ألا تكون غايته التصفح لتزويقه، بل ليشرف على ما يتضمنه من الأمثال.',
          createdAt: Date.now() - 3600000 * 2,
        },
      ],
      highlights: [],
    },
    content: {
      bookId: 'starter-kalila-wa-dimna',
      kind: 'chapters',
      chapters: [
        {
          id: 'ch-1',
          title: 'مقدمة الكتاب وفضل الحكمة',
          paragraphs: [
            'هذا كتاب كليلة ودمنة، وهو مما وضعته حكماء الهند من الأمثال والأحاديث التي ألهموا أن يدخلوا فيها أبلغ ما وجدوا من القول في النحو الذي أرادوا. ولم تزل العلماء من أهل كل ملة يلتمسون أن يُعقل عنهم، ويحتالون لذلك بصنوف الحيل، ويبتغون إخراج ما عندهم من العلل، حتى كان من تلك العلل وضع هذا الكتاب على أفواه البهائم والطير.',
            'فاجتمع لهم بذلك خلالٌ؛ أما هم فوجدوا منصرفاً في القول وشعاباً يأخذون منها، وأما الكتاب فجمع حكمةً ولهواً، فاختاره الحكماء لحكمته، والسفهاء للهوه، والمتعلم من الأحداث ناشط في حفظ ما صار إليه من أمرٍ يربط في صدره، ولا يدري ما هو، بل إنما هو بمنزلة الرجل الذي لما استكمل الرجولية وجد أبيه قد كنز له كنوزاً وعقد له عقوداً، فاستغنى بها عن الكدح فيما يعيش به.',
            'وينبغي للناظر في كتابنا هذا ألا تكون غايته التصفح لتزويقه، بل ليشرف على ما يتضمنه من الأمثال، حتى يأتي عليه، ويقف عند كل مثل وكلمة، ويعمل فيها رويته، ويكون كأصغر الإخوة الثلاثة الذين خلف لهم أبوهم المال الكثير، فبذّر الأخوان الكبيران ما صار إليهما فيما لا يجدي، أما الأصغر ففكّر في عاقبة أمره، وقال لنفسه: إن المال غادٍ ورائح، ولا يبقى منه إلا ما أُنفق في وجهه الصحيح.',
            'واعلم أن العلم والعمل توأمان لا ينفك أحدهما عن الآخر، فالعلم كالشجرة والعمل كالثمرة، وإنما صاحب العلم الذي يعمل بما يعلم، وإن كان قليل العلم؛ كالطبيب الذي يعلم دواء الداء فيداوي به نفسه قبل غيره. وأما من قرأ هذا الكتاب دون أن يتدبر معانيه، فمثله كمثل رجل أصاب في مفازة جوزاً كثيراً فلم يكسره ولم يذق لبه.',
          ],
        },
        {
          id: 'ch-2',
          title: 'باب الأسد والثور',
          paragraphs: [
            'قال دبشليم الملك لبيدبا الفيلسوف: اضرب لي مثلاً لمتحابين يقطع بينهما الكذوب المحتال حتى يحملهما على العداوة والبغضاء. قال الفيلسوف: إذا ابتُلي المتحابّان بأن يدخل بينهما الكذوب لم يلبثا أن يتقاطعا ويتدابرا، ومن أمثال ذلك أنه كان بأرض دستاوند رجل شيخ، وكان له ثلاثة بنين، فلما بلغوا أشدهم أسرفوا في مال أبيهم ولم يكونوا احترفوا حرفة يكسبون بها لأنفسهم خيراً.',
            'فلامهم أبوهم ووعظهم على سوء فعلهم، وكان من قوله لهم: يا بني، إن صاحب الدنيا يطلب ثلاثة أمور لن يدركها إلا بأربعة أشياء؛ أما الثلاثة التي يطلب فالسعة في المعيشة، والمنزلة في الناس، والزاد للآخرة. وأما الأربعة التي يحتاج إليها في درك هذه الثلاثة فاكتساب المال من أحسن وجه يكون، ثم حسن القيام على ما اكتسب منه، ثم استثماره، ثم إنفاقه فيما يصلح المعيشة ويرضي الأهل والإخوان.',
            'فأخذ أكبرهم بنصيحة أبيه وخرج في تجارة نحو أرض بعيدة، ومعه عجلة يجرها ثوران عظيمان يُقال لأحدهما شتربة وللآخر بندبة. وفي أثناء المسير ارتطم شتربة في وحل شديد، فأجهد الرجل نفسه في إخراجه حتى عجز، فوكّل به رجلاً يقيم عنده إلى أن يصح ويلحق به، فلما طال المقام على ذلك الرجل ملّ وتركه، وأخبر صاحبه أن الثور قد نفق.',
            'أما شتربة فاستجمع قواه وخرج من الوحل وانطلق يهيم على وجهه حتى انتهى إلى مرج مخصب كثير الماء والكلأ، فأقام فيه يرعى ويسمن حتى قوي بدنه واشتد صوته، فجعل يخور خواراً عظيماً يدوي في أرجاء الوادي. وكان قريباً من ذلك المرج أسدٌ هو ملك السباع، ومعه جند كثير، وكان الأسد ذا هيبة وبطش، غير أنه لم يكن قد رأى ثوراً قط ولا سمع خواره.',
          ],
        },
        {
          id: 'ch-3',
          title: 'حديث كليلة ودمنة في مجلس الأسد',
          paragraphs: [
            'فلما سمع الأسد خوار شتربة راعه ذلك وأوجس في نفسه خيفة، وأقام مكانه لا يبرح عرينه، وكره أن يُظهر لجنده ما ألمّ به من الفزع. وكان في جملة أتباع الأسد ابنا آوى يُقال لأحدهما كليلة وللآخر دمنة، وكانا ذوي دهاء وعلم وأدب، غير أن دمنة كان أشد طموحاً وأكثر شغفاً بطلب المنزلة والشرف.',
            'فقال دمنة لأخيه كليلة: ما شأن الأسد قد لزم مكانه لا يخرج ولا ينشط كما كان؟ فقال كليلة: ما شأنك أنت وهذا؟ إننا على باب ملكنا نأخذ ما نحتاج إليه ونسلم من الشرور، ولسنا من أهل المرتبة التي يتناول أهلها كلام الملوك والنظر في أمورهم، فامسك عن هذا، واعلم أنه من تكلف من القول والفعل ما ليس من شأنه أصابه ما أصاب القرد من النجار.',
            'قال دمنة: وكيف كان ذلك؟ قال كليلة: زعموا أن قرداً رأى نجاراً يشق خشبةً بوترين وهو راكب عليها، كلما شق منها ذراعاً أدخل فيها وتداً ونزع الآخر. فلما قام النجار لبعض حاجته وثب القرد وجلس على الخشبة ونزع الوتد بغير علم، فأطبقت عليه الخشبة فوقع مغشياً عليه، فكان ما لقي من النجار أشد مما لقي من الخشبة. ولهذا يقال: ليس كل الناس يصلح للأمور الجسام.',
            'فقال دمنة: قد سمعت ما ذكرت، ولكن اعلم أن ليس كل من يدنو من الملوك إنما يدنو لبطنه؛ فإن البطن يُشبعه كل مكان، وإنما يُلتمس القرب من السلطان ليرتفع الصديق وتُصان الكرامة. ومن عاش خاملاً قانعاً باليسير وهو قادر على المعالي كان كالكلب يفرح بالعظم اليابس. وأنا ذاهب إلى الأسد متلطفاً له عند هذه الفرصة؛ فإن ذا الرأي قد يبلغ بالحيلة ما لا يبلغه ذو القوة ببطشه.',
          ],
        },
        {
          id: 'ch-4',
          title: 'باب الحمامة المطوقة وقوة التعاون',
          paragraphs: [
            'زعموا أنه كان بأرض سكاونج مكان كثير الصيد ينتابه الصيادون، وكان في ذلك المكان شجرة كثيرة الأغصان ملتفة الورق فيها وكر غراب. فبينما الغراب ذات يوم في وكره إذ بصر بصياد قبيح المنظر على كتفه شبكة وفي يده عصا مقبلاً نحو الشجرة، فذعر الغراب وقال: لقد ساق هذا الرجل إلى هذا المكان إما حيني وإما حين غيري، فلأثبتن مكاني وأنظر ماذا يصنع.',
            'فنصب الصياد شبكته ونثر عليها الحب وكمن قريباً منها، فلم يلبث إلا قليلاً حتى مرت به الحمامة المطوقة وكانت سيدة الحمام ومعها حمام كثير، فعميت هي وصاحباتها عن الشرك فوقعن على الحب يلتقطنه، فعلِقن في الشبكة كلهن، وأقبل الصياد فرحاً مسروراً. فجعلت كل حمامة تضطرب في حبائلها وتلتمس الخلاص لنفسها خاصة.',
            'قالت المطوقة: لا تخاذلن في المعالجة ولا تكن نفس إحداكن أهم إليها من نفس صاحبتها، ولكن نتعاون جميعاً ونطير كطائر واحد، فينجو بعضنا ببعض. فجمعن أنفسهن ووثبن وثبة واحدة فقلعن الشبكة وعلون بها في الجو، ولم ييأس الصياد منهن فتبعهن على أثرهن يظن أنهن لا يلبثن أن يقعن.',
            'فقالت المطوقة لصاحباتها: إن هذا الصياد مجدٌّ في طلبنا، وإن نحن أخذنا في الفضاء لم نخفَ عليه، ولكن نتوجه إلى العمران والشجر فينقطع عنا أثره، ولي في مكان كذا جرذٌ هو لي أخٌ وصديق، فلو انتهينا إليه قطع عنا هذه الحبائل. ففعلن ذلك، وحين وصلن إلى الجرذ أراد أن يبدأ بقطع عقد المطوقة فقالت له: ابدأ بقطع عقد سائر الحمام ثم أقبل بعد ذلك على عقدي، فإني أخاف إن بدأت بي أن تملّ وتكسل عن قطع ما بقي، فاستحسن الجرذ وفاءها وخلصهن جميعاً.',
          ],
        },
      ],
    },
  },
  {
    book: {
      id: 'starter-hayy-ibn-yaqzan',
      title: 'حي بن يقظان',
      author: 'ابن طفيل الأندلسي',
      language: 'ar',
      direction: 'rtl',
      coverUrl: coverHayy,
      coverAccent: '#8C6239',
      category: 'فلسفة وتأمل',
      shelf: 'فكر وفلسفة',
      status: 'want',
      source: 'starter',
      description: 'قصة فلسفية أندلسية بديعة تتتبع رحلة العقل الإنساني الفطري في جزيرة نائية من الملاحظة الحسية حتى إدراك الحقائق الكونية.',
      addedAt: Date.now() - 86400000 * 5,
      lastReadAt: null,
      currentPage: 0,
      totalPages: 9,
      currentChapterIndex: 0,
      currentChapterTitle: 'الجزيرة الهادئة وظهور حي',
      charOffset: 0,
      progressPercent: 0,
      readingSeconds: 0,
      bookmarks: [],
      highlights: [],
    },
    content: {
      bookId: 'starter-hayy-ibn-yaqzan',
      kind: 'chapters',
      chapters: [
        {
          id: 'hayy-1',
          title: 'الجزيرة الهادئة وظهور حي',
          paragraphs: [
            'ذكر سلفنا الصالح أن جزيرةً من جزائر الهند التي تحت خط الاستواء هي أعدل بقاع الأرض هواءً، وأتمها لشروق النور الأعلى عليها استعداداً، تحفّ بها البحار الصافية وتكسو سهولها الأشجار المثمرة طوال العام، فلا يشتد فيها حرٌ ولا يقسو فيها برد.',
            'وفي غيضةٍ ظليلة من تلك الجزيرة، استجاب القدر لطفلٍ رضيعٍ قذفه البحر في تابوتٍ محكم، فحنّت عليه ظبيةٌ فقدت طلاها الصغير، فكانت ترضعه وتؤويه وتذود عنه الحر والقرّ حتى اشتد عوده ودرج يمشي على قدميه، يقلد أصوات الطيور والظباء ويألف مراعي الجزيرة ومشاربها.',
            'ومع توالي المواسم، أخذ الفتى يتأمل جسمه ويقارنه بسائر الحيوانات التي حوله؛ فرأى أنها مكسوة بالوبر أو الريش، ولها قرونٌ وأنيابٌ ومخالبُ تحميها، أما هو فعارٍ لا سلاح له إلا يداه اللتان تملكان من الدقة والبراعة ما لا تملكه سائر الكائنات، وعقلٌ يربط بين الأسباب والمسببات.',
          ],
        },
        {
          id: 'hayy-2',
          title: 'اكتشاف الحرفة وسرّ النار',
          paragraphs: [
            'شرع حيّ يستعين بيديه وعقله ليصنع لنفسه ما عوضته الطبيعة به غيره من المخلوقات؛ فاتخذ من أوراق الشجر العريضة ومن جلود الحيوانات كساءً يقيه لفح الشمس وبلل المطر، وهذّب من أغصان الأشجار القوية عصياً متينةً يدافع بها عن نفسه ويقطف بها الثمار العالية.',
            'وفي يومٍ عاصف، رأى في أجمةٍ من القصب ناراً انقدحت من احتكاك العيدان اليابسة ببعضها، فبهرته صورتها المضيئة وصعودها الدائم إلى الأعلى. اقترب منها بحذر، وأحسّ بحرارتها الدافئة حين مدّ يده نحوها، فأخذ قبساً من جمرها وحفظه في مغارته يتعهده بالحطب الجاف ليلاً ونهاراً.',
            'تأمل حيّ في أثر النار حين وقع فيها شيءٌ من صيد البحر، ففاح منه عبقٌ شهيّ وتبدّل طعمه، فأدرك أن في هذا العنصر المشرق قوةً تحوّل الأشياء وتنضجها وتبدّد ظلمة الليل، فازداد شغفه بمعرفة أصل الأشياء وطبائع العناصر الأربعة: الأرض والماء والهواء والنار.',
          ],
        },
        {
          id: 'hayy-3',
          title: 'النظر في السماء ووحدة الكون',
          paragraphs: [
            'لما استوفى حيّ التأمل في عالم الأرض من نبات وحيوان وجماد، رفع بصره إلى السماء الصافية ليلاً، فراقب مسير الكواكب وطلوع الشمس وغروبها وتبدل منازل القمر، ولاحظ نظاماً محكماً لا يضطرب ولا يتخلف لحظة واحدة.',
            'أيقن في قرارة نفسه أن هذا العالم المنظوم بأفلاكه وكائناته لا بد له من صانع حكيم مبدع لا يُدرك بالحواس الظاهرة، وإنما يُعرف بآثار حكمته وإتقانه في كل ورقة شجر ونبض حياة ومدار كوكب.',
            'وهكذا تحوّلت جزيرته الصامتة إلى مدرسة كبرى للتأمل الهادئ، حيث يصبح السكون وسيلةً للفهم، وتغدو الملاحظة الصبورة باباً إلى طمأنينة النفس ومعرفة مكان الإنسان في هذا الكون الفسيح.',
          ],
        },
      ],
    },
  },
  {
    book: {
      id: 'starter-sherlock-holmes',
      title: 'The Adventures of Sherlock Holmes',
      author: 'Arthur Conan Doyle',
      language: 'en',
      direction: 'ltr',
      coverUrl: coverSherlock,
      coverAccent: '#1D4334',
      category: 'Classic Mystery',
      shelf: 'كلاسيكيات عالمية',
      status: 'reading',
      source: 'starter',
      description: 'Twelve iconic detective stories chronicling the razor-sharp deductions of Sherlock Holmes and Dr. John Watson in gaslit Victorian London.',
      addedAt: Date.now() - 86400000 * 7,
      lastReadAt: Date.now() - 86400000,
      currentPage: 2,
      totalPages: 10,
      currentChapterIndex: 0,
      currentChapterTitle: 'I. A Scandal in Bohemia',
      charOffset: 1120,
      progressPercent: 22,
      readingSeconds: 610,
      bookmarks: [],
      highlights: [
        {
          id: 'hl-starter-1',
          pageIndex: 0,
          chapterTitle: 'I. A Scandal in Bohemia',
          text: 'You see, but you do not observe. The distinction is clear.',
          note: 'اقتباس رائع عن الفرق بين النظر والملاحظة الدقيقة',
          createdAt: Date.now() - 86400000,
        },
      ],
    },
    content: {
      bookId: 'starter-sherlock-holmes',
      kind: 'chapters',
      chapters: [
        {
          id: 'sh-1',
          title: 'I. A Scandal in Bohemia',
          paragraphs: [
            'To Sherlock Holmes she is always the woman. I have seldom heard him mention her under any other name. In his eyes she eclipses and predominates the whole of her sex. It was not that he felt any emotion akin to love for Irene Adler. All emotions, and that one particularly, were abhorrent to his cold, precise but admirably balanced mind.',
            'He was, I take it, the most perfect reasoning and observing machine that the world has seen, but as a lover he would have placed himself in a false position. Grit in a sensitive instrument, or a crack in one of his own high-power lenses, would not be more disturbing than a strong emotion in a nature such as his.',
            'One night—it was on the twentieth of March, 1888—I was returning from a journey to a patient, when my way led me through Baker Street. As I passed the well-remembered door, which must always be associated in my mind with my wooing, and with the dark incidents of the Study in Scarlet, I was seized with a keen desire to see Holmes again.',
            'His rooms were brilliantly lit, and, even as I looked up, I saw his tall, spare figure pass twice in a dark silhouette against the blind. He was pacing the room swiftly, eagerly, with his head sunk upon his chest and his hands clasped behind him. To me, who knew his every mood and habit, his attitude and manner told their own story. He was at work again.',
            'I rang the bell and was shown up to the chamber which had formerly been in part my own. His manner was not effusive. It seldom was; but he was glad, I think, to see me. With hardly a word spoken, but with a kindly eye, he waved me to an armchair, threw across his case of cigars, and indicated a spirit case and a gasogene in the corner.',
          ],
        },
        {
          id: 'sh-2',
          title: 'II. The Art of Observation',
          paragraphs: [
            '“Wedlock suits you,” he remarked. “I think, Watson, that you have put on seven and a half pounds since I saw you.” “Seven!” I answered. “Indeed, I should have thought a little more. Just a trifle more, I fancy, Watson. And in practice again, I observe. You did not tell me that you intended to go into harness.”',
            '“Then, how do you know?” “I see it, I deduce it. How do I know that you have been getting yourself very wet lately, and that you have a most clumsy and careless servant girl?” “My dear Holmes,” said I, “this is too much. You would certainly have been burned, had you lived a few centuries ago.”',
            '“It is simplicity itself,” said he; “my eyes tell me that on the inside of your left shoe, just where the firelight strikes it, the leather is scored by six almost parallel cuts. Obviously they have been caused by someone who has very carelessly scraped round the edges of the sole in order to remove crusted mud from it. Hence, you see, my double deduction that you had been out in vile weather, and that you had a particularly malignant boot-slitting specimen of the London slavey.”',
            '“When I hear you give your reasons,” I remarked, “the thing always appears to me to be so ridiculously simple that I could easily do it myself, though at each successive instance of your reasoning I am baffled until you explain your process. And yet I believe that my eyes are as good as yours.”',
            '“Quite so,” he answered, lighting a cigarette, and throwing himself down into an armchair. “You see, but you do not observe. The distinction is clear. For example, you have frequently seen the steps which lead up from the hall to this room. How many are there?” “How many? I don’t know.” “Quite so! You have not observed. And yet you have seen. Now, I know that there are seventeen steps, because I have both seen and observed.”',
          ],
        },
        {
          id: 'sh-3',
          title: 'III. The Note on Bohemian Paper',
          paragraphs: [
            '“By the way, since you are interested in these little problems, and since you are good enough to chronicle one or two of my trifling experiences, you may be interested in this.” He threw over a sheet of thick, pink-tinted note-paper which had been lying open upon the table. “It came by the last post,” said he. “Read it aloud.”',
            'The note was undated, and without either signature or address. “There will call upon you tonight, at a quarter to eight o’clock,” it said, “a gentleman who desires to consult you upon a matter of the very deepest moment. Your recent services to one of the royal houses of Europe have shown that you are one who may safely be trusted with matters which are of an importance which can hardly be exaggerated.”',
            '“This is indeed a mystery,” I remarked. “What do you imagine that it means?” “I have no data yet. It is a capital mistake to theorize before one has data. Insensibly one begins to twist facts to suit theories, instead of theories to suit facts. But the note itself. What do you deduce from it?”',
            'I carefully examined the writing, and the paper upon which it was written. “The man who wrote it was presumably well to do,” I remarked, endeavouring to imitate my companion’s processes. “Such paper could not be bought under half a crown a packet. It is peculiarly strong and stiff.”',
            '“Peculiar—that is the very word,” said Holmes. “It is not an English paper at all. Hold it up to the light.” I did so, and saw a large E with a small g, a P, and a large G with a small t woven into the texture of the paper. “It was made in Bohemia,” Holmes concluded quietly, just as the sharp sound of horses’ hoofs and grating wheels came against the curb outside.',
          ],
        },
      ],
    },
  },
  {
    book: {
      id: 'starter-meditations',
      title: 'Meditations',
      author: 'Marcus Aurelius',
      language: 'en',
      direction: 'ltr',
      coverUrl: coverMeditations,
      coverAccent: '#5C2630',
      category: 'Stoic Philosophy',
      shelf: 'فكر وفلسفة',
      status: 'finished',
      source: 'starter',
      description: 'Personal reflections of Roman Emperor Marcus Aurelius on inner stillness, resilience, duty, and living in harmony with reason.',
      addedAt: Date.now() - 86400000 * 14,
      lastReadAt: Date.now() - 86400000 * 2,
      currentPage: 5,
      totalPages: 6,
      currentChapterIndex: 1,
      currentChapterTitle: 'Book IV — The Inner Citadel',
      charOffset: 2900,
      progressPercent: 100,
      readingSeconds: 1840,
      completedAt: Date.now() - 86400000 * 2,
      bookmarks: [],
      highlights: [],
    },
    content: {
      bookId: 'starter-meditations',
      kind: 'chapters',
      chapters: [
        {
          id: 'med-1',
          title: 'Book II — Dawn Reflections',
          paragraphs: [
            'Begin the morning by saying to thyself, I shall meet with the busybody, the ungrateful, arrogant, deceitful, envious, unsocial. All these things happen to them by reason of their ignorance of what is good and evil. But I who have seen the nature of the good that it is beautiful, and of the bad that it is ugly, can neither be injured by any of them, nor can I be angry with my kinsman, nor hate him.',
            'Remember how long thou hast been putting off these things, and how often thou hast received an opportunity from the gods, and yet dost not use it. Thou must now at last perceive of what universe thou art a part, and that a limit of time is fixed for thee, which if thou dost not use for clearing away the clouds from thy mind, it will go and thou wilt go, and it will never return.',
            'Every moment think steadily as a Roman and a man to do what thou hast in hand with perfect and simple dignity, and feeling of affection, and freedom, and justice; and to give thyself relief from all other thoughts.',
          ],
        },
        {
          id: 'med-2',
          title: 'Book IV — The Inner Citadel',
          paragraphs: [
            'Men seek retreats for themselves, houses in the country, sea-shores, and mountains; and thou too art wont to desire such things very much. But this is altogether a mark of the most common sort of men, for it is in thy power whenever thou shalt choose to retire into thyself.',
            'For nowhere either with more quiet or more freedom from trouble does a man retire than into his own soul, particularly when he has within him such thoughts that by looking into them he is immediately in perfect tranquillity. Constantly then give to thyself this retreat, and renew thyself.',
            'The happiness of your life depends upon the quality of your thoughts: therefore, guard accordingly, and take care that you entertain no notions unsuitable to virtue and reasonable nature. Very little is needed to make a happy life; it is all within yourself, in your way of thinking.',
          ],
        },
      ],
    },
  },
];
