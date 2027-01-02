/**
 * The email that says LangQuest answered an organization's request to bring its content in (docs/own-content.md), in
 * the language the app showed when it was sent. LangQuest's own words to the admin go in it as staff wrote them. A new
 * language of the app does not compile until it has its lines.
 */
import { dateFormatter, type UiLanguage } from '@langquest-next/core';

interface Lines { subject: string; answered: string; ready: string; date: string; closed: string; open: string }

export const CONTENT_REQUEST_WORDS: Record<UiLanguage, Lines> = {
  en: { subject: 'LangQuest answered about your content', answered: 'The LangQuest team answered your request to bring in your content.', ready: 'Your content is ready to check.', date: 'Your content is ready to check on {date}.', closed: 'The LangQuest team closed your request.', open: 'To see it and to answer, open LangQuest on a computer:' },
  es: { subject: 'LangQuest respondió sobre tu contenido', answered: 'El equipo de LangQuest respondió a tu solicitud de traer tu contenido.', ready: 'Tu contenido está listo para revisar.', date: 'Tu contenido estará listo para revisar el {date}.', closed: 'El equipo de LangQuest cerró tu solicitud.', open: 'Para verlo y responder, abre LangQuest en una computadora:' },
  pt: { subject: 'O LangQuest respondeu sobre o seu conteúdo', answered: 'A equipe do LangQuest respondeu ao seu pedido para trazer o seu conteúdo.', ready: 'O seu conteúdo está pronto para conferir.', date: 'O seu conteúdo estará pronto para conferir em {date}.', closed: 'A equipe do LangQuest encerrou o seu pedido.', open: 'Para ver e responder, abra o LangQuest em um computador:' },
  fr: { subject: 'LangQuest a répondu à propos de votre contenu', answered: 'L’équipe LangQuest a répondu à votre demande d’importer votre contenu.', ready: 'Votre contenu est prêt à vérifier.', date: 'Votre contenu sera prêt à vérifier le {date}.', closed: 'L’équipe LangQuest a fermé votre demande.', open: 'Pour le voir et répondre, ouvrez LangQuest sur un ordinateur :' },
  ar: { subject: 'ردّ فريق LangQuest بشأن محتواكم', answered: 'ردّ فريق LangQuest على طلبكم لإدخال محتواكم.', ready: 'محتواكم جاهز للمراجعة.', date: 'سيكون محتواكم جاهزًا للمراجعة في {date}.', closed: 'أغلق فريق LangQuest طلبكم.', open: 'لرؤيته والرد عليه، افتحوا LangQuest على كمبيوتر:' },
  sw: { subject: 'LangQuest imejibu kuhusu maudhui yako', answered: 'Timu ya LangQuest imejibu ombi lako la kuleta maudhui yako.', ready: 'Maudhui yako yako tayari kukaguliwa.', date: 'Maudhui yako yatakuwa tayari kukaguliwa tarehe {date}.', closed: 'Timu ya LangQuest imefunga ombi lako.', open: 'Ili kuyaona na kujibu, fungua LangQuest kwenye kompyuta:' },
  ha: { subject: 'LangQuest ta amsa game da abubuwanku', answered: 'Ƙungiyar LangQuest ta amsa buƙatarku ta shigo da abubuwanku.', ready: 'Abubuwanku suna shirye don dubawa.', date: 'Abubuwanku za su kasance a shirye don dubawa a ranar {date}.', closed: 'Ƙungiyar LangQuest ta rufe buƙatarku.', open: 'Don gani da ba da amsa, buɗe LangQuest a kwamfuta:' },
  am: { subject: 'LangQuest ስለ ይዘትዎ መልስ ሰጥቷል', answered: 'የLangQuest ቡድን ይዘትዎን ለማስገባት ላቀረቡት ጥያቄ መልስ ሰጥቷል።', ready: 'ይዘትዎ ለመፈተሽ ዝግጁ ነው።', date: 'ይዘትዎ በ{date} ለመፈተሽ ዝግጁ ይሆናል።', closed: 'የLangQuest ቡድን ጥያቄዎን ዘግቷል።', open: 'ለማየትና ለመመለስ LangQuestን በኮምፒውተር ላይ ይክፈቱ፦' },
  hi: { subject: 'LangQuest ने आपकी सामग्री के बारे में जवाब दिया', answered: 'LangQuest टीम ने आपकी सामग्री लाने के अनुरोध का जवाब दिया।', ready: 'आपकी सामग्री जाँचने के लिए तैयार है।', date: 'आपकी सामग्री {date} को जाँचने के लिए तैयार होगी।', closed: 'LangQuest टीम ने आपका अनुरोध बंद कर दिया।', open: 'इसे देखने और जवाब देने के लिए कंप्यूटर पर LangQuest खोलें:' },
  bn: { subject: 'LangQuest আপনার কনটেন্ট নিয়ে উত্তর দিয়েছে', answered: 'LangQuest দল আপনার কনটেন্ট আনার অনুরোধের উত্তর দিয়েছে।', ready: 'আপনার কনটেন্ট যাচাই করার জন্য প্রস্তুত।', date: 'আপনার কনটেন্ট {date} তারিখে যাচাই করার জন্য প্রস্তুত হবে।', closed: 'LangQuest দল আপনার অনুরোধটি বন্ধ করেছে।', open: 'দেখতে ও উত্তর দিতে কম্পিউটারে LangQuest খুলুন:' },
  ne: { subject: 'LangQuest ले तपाईंको सामग्रीबारे जवाफ दियो', answered: 'LangQuest टोलीले तपाईंको सामग्री ल्याउने अनुरोधको जवाफ दियो।', ready: 'तपाईंको सामग्री जाँच्न तयार छ।', date: 'तपाईंको सामग्री {date} मा जाँच्न तयार हुनेछ।', closed: 'LangQuest टोलीले तपाईंको अनुरोध बन्द गर्‍यो।', open: 'यो हेर्न र जवाफ दिन कम्प्युटरमा LangQuest खोल्नुहोस्:' },
  id: { subject: 'LangQuest menjawab tentang konten Anda', answered: 'Tim LangQuest menjawab permintaan Anda untuk memasukkan konten Anda.', ready: 'Konten Anda siap diperiksa.', date: 'Konten Anda siap diperiksa pada {date}.', closed: 'Tim LangQuest menutup permintaan Anda.', open: 'Untuk melihat dan menjawabnya, buka LangQuest di komputer:' },
  'zh-Hans': { subject: 'LangQuest 已就您的内容作出回复', answered: 'LangQuest 团队已回复您导入内容的请求。', ready: '您的内容已可检查。', date: '您的内容将于 {date} 可供检查。', closed: 'LangQuest 团队已关闭您的请求。', open: '如需查看和回复，请在电脑上打开 LangQuest：' },
  th: { subject: 'LangQuest ตอบเรื่องเนื้อหาของคุณแล้ว', answered: 'ทีม LangQuest ตอบคำขอนำเนื้อหาของคุณเข้ามาแล้ว', ready: 'เนื้อหาของคุณพร้อมให้ตรวจแล้ว', date: 'เนื้อหาของคุณจะพร้อมให้ตรวจในวันที่ {date}', closed: 'ทีม LangQuest ปิดคำขอของคุณแล้ว', open: 'หากต้องการดูและตอบ ให้เปิด LangQuest บนคอมพิวเตอร์:' },
  my: { subject: 'LangQuest က သင့်အကြောင်းအရာအတွက် ပြန်ဖြေထားသည်', answered: 'သင့်အကြောင်းအရာ ထည့်သွင်းရန် တောင်းဆိုချက်ကို LangQuest အဖွဲ့က ပြန်ဖြေထားသည်။', ready: 'သင့်အကြောင်းအရာကို စစ်ဆေးရန် အဆင်သင့်ဖြစ်ပါပြီ။', date: 'သင့်အကြောင်းအရာကို {date} တွင် စစ်ဆေးရန် အဆင်သင့်ဖြစ်ပါမည်။', closed: 'LangQuest အဖွဲ့က သင့်တောင်းဆိုချက်ကို ပိတ်လိုက်သည်။', open: 'ကြည့်ရန်နှင့် ပြန်ဖြေရန် ကွန်ပျူတာတွင် LangQuest ကို ဖွင့်ပါ-' },
  tl: { subject: 'Sumagot ang LangQuest tungkol sa iyong nilalaman', answered: 'Sumagot ang team ng LangQuest sa hiling mong ipasok ang iyong nilalaman.', ready: 'Handa nang suriin ang iyong nilalaman.', date: 'Handa nang suriin ang iyong nilalaman sa {date}.', closed: 'Isinara ng team ng LangQuest ang iyong hiling.', open: 'Para makita ito at sumagot, buksan ang LangQuest sa computer:' }
};

const linesOf = (language: string): [string, Lines] => (Object.hasOwn(CONTENT_REQUEST_WORDS, language) ? [language, CONTENT_REQUEST_WORDS[language as UiLanguage]] : ['en', CONTENT_REQUEST_WORDS.en]);

export interface ContentAnswer { language: string; body: string; step: 'making' | 'date' | 'ready' | 'closed' | null; dueOn: string | null }

/** One answer's subject and text. The day is written as its language writes one. */
export function contentRequestEmail(a: ContentAnswer, url: string): { subject: string; text: string } {
  const [language, w] = linesOf(a.language);
  const day = a.dueOn ? dateFormatter(language, { dateStyle: 'full', timeZone: 'UTC' }).format(new Date(`${a.dueOn}T12:00:00Z`)) : '';
  const step = a.step === 'ready' ? w.ready : a.step === 'closed' ? w.closed : a.step && day ? w.date.replace('{date}', day) : null;
  return { subject: w.subject, text: [step ?? w.answered, ...(a.body ? ['', a.body] : []), '', w.open, url].join('\n') };
}
