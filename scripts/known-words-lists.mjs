/**
 * The handwritten lists behind the words Claude may read (scripts/known-words.mjs makes the database's
 * list from them and from the app's own texts; docs/decisions/2026-12-31-claude-gets-no-personal-data.md).
 * Public words only: nothing here comes from a person's text or from the database.
 */

const words = (s) => s.trim().split(/\s+/);

/** Everyday words people use to describe a problem, which the app's own texts may lack. */
export const EVERYDAY = {
  en: words(`a able about above across actually after again against ago all almost alone along already also although always am an and another
    answer any anymore anyone anything anyway anywhere appear appeared appears are around as ask asked asking at audio away back bad be because become
    been before began begin behind being below best better between big bit black blank blue book both bottom bought box break broke broken button
    buttons by call called came can cannot can't card careful cause change changed changes changing charge chapter chapters check checked choose chose
    church clear click clicked clicking close closed closes come comes coming complete completely computer confused confusing connect connected connection
    continue continued copy correct correctly could couldn't country crash crashed crashes crashing cut data day days deep delete deleted did didn't
    different difficult disappear disappeared disappears do does doesn't doing done don't down download downloaded downloading downloads draft drag drop
    during each early easier easy edit either else empty end ended enough enter entered error errors even ever every everyone everything example except
    expect expected explain fail failed failing fails far fast feature feel few file files final finally find fine finish finished first fix fixed font
    for forever forgot found freeze freezes friend friends from froze frozen full funny game get gets getting give given gives go goes going gone good got
    great green group had half hand happen happened happening happens hard has hasn't have haven't having he hear heard heavy hello help helped helpful
    her here hers herself hey hi high him himself his hold home hope hour hours house how however hundred i idea if image images important impossible in
    inside instead internet into is isn't issue issues it it's its itself just keep keeps kept key keyboard kind knew know known lag language languages
    large last late later least leave left less let letter letters life light like liked line lines list listen listening little live load loaded
    loading loads local long longer look looked looking looks lost lot loud love low made make makes making man many mark marked may maybe me mean means
    meant meanwhile message messages microphone middle might mine minute minutes missing mistake mobile moment money month months more morning most mostly
    mouth move moved moving much music must my myself name names near nearly need needed needs network never new next nice night no nobody noise none
    normal not nothing notice noticed now number numbers of off offline often ok okay old on once one ones online only open opened opening opens option
    or order other others our out over own page pages paper part parts passage passages password past pause paused people perfect perhaps person phone
    phones photo pick picture pictures piece place places play played playback playing plays please point possible power press pressed pressing prevent
    previous problem problems properly pull pulled push pushed put question questions quick quickly quiet quite quit quits ran rather read reader reading
    ready real really reason receive received record recorded recording recordings records red refresh refused reinstall reinstalled remember remove
    removed repeat reply report request restart restarted return review reviewer right room run running runs sad said same save saved saves saving saw
    say saying says school screen scroll scrolled search second seconds see seeing seem seemed seems seen select selected send sending sends sent separate
    set setting settings several shall share shared sharing she should shouldn't show showed showing shown shows shut side sign signal signed silent
    similar simple since single sit size skip skipped skips sleep slow slowly small so some somebody someone something sometimes somewhere soon sorry
    sort sound sounds speak speaker speaking spell spelling spent spin spinning spins stand start started starting starts stay stays step steps still
    stop stopped stopping stops storage story strange stuck study such suddenly suggest suggestion sure swipe switch switched sync synced syncing system
    tablet take takes taking talk tap tapped tapping taps teach team tell terrible test tested testing text than thank thanks that that's the their them
    then there these they thing things think third this those though thought three through till time times tiny tired to today together told tomorrow too
    took top touch translate translated translating translation translator translators tried try trying turn turned turning turns twice two type typed
    typing under understand unfortunately until up update updated updates upload uploaded uploading uploads upon us use used useful user using usually
    verse verses version very video videos view village voice volume wait waited waiting waits walk want wanted wants warning was wasn't watch way we week
    weeks well went were weren't what what's whatever when whenever where whether which while white who whole whose why wide wifi will window wish with
    within without won't word words work worked working works world worse worst would wouldn't write writing written wrong wrote year years yellow yes
    yesterday yet you your yours yourself zero zoom i'm i've i'd i'll we're we've you're they're there's let's
    cant wont dont doesnt didnt isnt wasnt couldnt im ive thats whats pls plz alright anyways greetings regards apps bug bugs glitch annoying slowdown buffering lagging
    dear brother brothers sister sisters mother father parents child children leader leaders pastor elder elders teacher teachers student students woman women men boy girl`),
  fr: words(`a à absent actuellement affiche afficher ai aide aider ailleurs aime aimerais ainsi ajouter aller alors ancien appareil appelle appli application
    apprendre appuie appuyé appuyer après arrête arrêté arrêter arrive arrivé arriver as assez attend attendre attends au aucun aucune aujourd'hui auparavant
    aura aussi autre autres aux avait avant avec avez aviez avoir avons bas beaucoup besoin bien bientôt blanc blanche bloque bloqué bloquée bon bonjour
    bonne bonsoir bouton boutons bug ça cause ce ceci cela celle celui ces cet cette ceux chaque charge chargé chargement charger chapitre chapitres chercher
    chez choisi choisir chose choses ci cinq clavier clique cliqué cliquer combien comme commence commencé commencer comment complet comprend comprendre
    comprends compte connecté connecter connexion continuer contre corriger côté coupe coupé coupure créer dans de début demande demandé demander demain
    dernier dernière derrière des dès descend dessous dessus deux deuxième devait devant devient devrait difficile dire dis disparaît disparaissent disparu
    dit dix doit doivent donc donne donner dont du durée écoute écouter écran écrire écris écrit effacé effacer elle elles en encore enfin enregistre
    enregistré enregistrement enregistrements enregistrer ensemble ensuite entend entendre entends entre envoi envoie envoyé envoyer erreur erreurs es
    essaie essayé essayer est et étaient étais était étant été être eu eux explique expliquer face facile faire fais fait faites faut faux fenêtre ferme
    fermé fermer fichier fichiers fin fini finir fois font fonctionne fonctionnait fonctionnent fonctionner gauche gens grand grande gros groupe gros habitude
    haut heure heures hier hors ici idée il ils image images impossible installé installer inutile j'ai jamais jaune je jour jours jusqu'à jusque juste la
    là laisse langue langues le lent lente lentement lettre lettres leur leurs lien ligne lire lis lit livre long longtemps lors lorsque lui ma maintenant
    mais maison mal malgré manière manque manquent marche marchait marcher me même mes message met mettre micro mien mieux mille minute minutes mis mode moi
    moins mois moment mon montre mot mots mis musique n'a n'ai n'est ne ni nom nombre noms non nos noter notre nous nouveau nouvelle nuit numéro on ont
    options ordinateur ordre ou où oublié oui ouvert ouvre ouvrir page pages par parce pareil parfois parle parler part partager partie partir pas passage
    passages passe passé pendant pense perdu perdus personne personnes petit petite peu peut peuvent peux photo place plein plus plusieurs plutôt point
    portable porte possible pour pourquoi pourrait pouvoir première premier prend prendre pris problème problèmes propre près presque puis qu'il qu'on quand quatre
    que quel quelle quelqu'un quelque quelques question qui quitte quitter quoi rapide rapidement recommencer reçois reçoit reçu réessayé réessayer regarder rends
    reste rester retour retourner revenir revient rien rouge route sa sais sait sans sauvegarde sauvegarder se seconde secondes selon semaine semaines
    semble sera serait ses seul seule seulement si sinon six son sont sous souvent suis suite supprimé supprimer sur sûr synchronisation synchronise
    synchroniser ta tablette tant tard te télécharge téléchargement télécharger téléphone téléphones temps tes texte textes toi tombe ton tôt toucher
    toujours tourne tous tout toute toutes traducteur traducteurs traduction traductions traduire travail travaille travailler très trois trop trouve
    trouvé trouver tu un une utilise utiliser va vais valider vas vers verset versets version veut veux vidéo vide vient village vite voici voilà voir
    vois voit voix volume vont vos votre voudrais voulais vous vrai vraiment vu y merci bonjour salut`),
  es: words(`a abajo abierto abre abrir acá aceptar además adelante adentro adónde afuera agregar ahí ahora al algo alguien algún alguna algunas algunos allá allí
    alto antes anterior aparece aparecen aparecer aparte aplicación app aprender apretar aquel aquí arreglar arriba así atrás audio audios aún aunque ayer
    ayuda ayudar azul bajar bajo bastante bien blanca blanco borra borrado borrar borró botón botones bueno buena buenas buenos busca buscar cada cambia
    cambiar cambié cambio cambios capítulo capítulos carga cargado cargando cargar casa casi caso celular cerca cerrado cerrar cierra cinco clave como cómo
    completa completamente completo comprar comprendo con conecta conectar conexión conmigo contra contraseña copia correctamente corregir corta cortado cosa
    cosas crear creo cual cuál cualquier cuando cuándo cuánto cuatro cuenta cuesta da dar de debajo debe debería deja dejar dejó del delante demás demasiado
    dentro derecha desaparece desaparecen desapareció descarga descargar desde despacio después detrás día días dice dicen dicho diferente difícil dijo dónde
    donde dos durante e el él ella ellas ellos en encima encontrar encuentro enfrente entender entiendo entonces entra entrar entre enviado enviar envío equipo
    era eran eres error errores es esa esas escribe escribir escrito escuchar escucha escucho ese eso esos esta está ésta estaba estaban estado están estar
    estas este estos estoy explicar falla falló falta faltan favor fin final foto fotos frase fue fuera fueron funciona funcionaba funcionan funcionar gente
    gracias graba grabación grabaciones grabado grabando grabar grande grandes grupo guarda guardado guardar guardó gusta gustaría ha había habla hablar hace
    hacer hacia hacía hago han hasta hay he hecho hermano hermana hice hizo hola hora horas hoy idea idioma idiomas igual imagen imposible incluso internet
    ir ítem izquierda jamás junto juntos la lado larga largo las le leer lengua lenguas lenta lento letra letras leyendo libro libros línea lista listo llama
    llega llegar llegó lleva lo los lugar luego luz mal mala malo mañana manera mano mapa más mayor me mejor menos mensaje mensajes mes meses mi mí micrófono
    mientras minuto minutos mío mis misma mismo modo momento mostrar mucha muchas mucho muchos muestra música muy nada nadie necesitamos necesito negro ni
    ningún ninguna ninguno no noche nombre nombres normal nos nosotros nota nuestra nuestro nueva nuevo nuevos número números nunca o ocho oír oigo opción
    opciones otra otras otro otros página páginas palabra palabras pantalla para parece parte pasa pasaje pasajes pasando pasar pasó pausa pedir pequeño perder
    perdí perdido perdieron perdió perdón perfecto pero persona personas pide poco pocos poder podemos podría poner pongo por porque posible pregunta preguntas
    presiono primer primera primero probar probé problema problemas programa pronto propio próximo puede pueden puedo pues puesto punto que qué quedó queda
    quiere quiero quién quien quitar quizás rápido razón real recibir recibo red reproduce reproducir responder respuesta revisar revisión rojo ruido sabe
    saber sale salir salió se sé sea seguir segundo segundos seis semana semanas señal ser será si sí siempre siento siete sigue siguiente silencio simple sin
    sincroniza sincronizar sino sistema sobre sola solamente solo sólo somos son sonido soy su subir subió suena sugerencia sus tabla tableta también tampoco
    tan tanto tarda tarde teclado teléfono teléfonos tenemos tener tenga tengo tercera texto textos ti tiempo tiene tienen toca tocar toco toda todas todavía
    todo todos toma trabaja trabajar trabajo traducción traducciones traducir traductor traductores tras trata tratar tres tu tú tuve última último un una
    unas uno unos usa usar uso usted ustedes va vacía vacío vamos van varias varios ve veces velocidad ven veo ver verdad versículo versículos versión vez
    video videos vídeo viejo viene volver volví voy voz vuelve vuelvo y ya yo zona`),
  pt: words(`a à abaixo aberto abre abrir acabou aceitar acho achei acima acontece aconteceu adicionar agora ai aí ainda ajuda ajudar algo alguém algum alguma
    algumas alguns ali além amanhã ano anos anterior antes ao aos apaga apagado apagar apagou aparece aparecem aparecer aplicativo aplicação aperto apenas
    aprender aqui aquela aquele aquilo arquivo arquivos arrumar as às assim até atrás através atualizar áudio áudios azul baixa baixar baixei baixo bastante
    bem boa bom botão botões branca branco busca buscar cada caiu capítulo capítulos carrega carregando carregar casa caso celular celulares certo cinco clicar clico
    cliquei coisa coisas com começa começar começo como completa completo computador comigo conecta conectar conexão confuso conforme consegue conseguimos
    consigo conta continua continuar contra cópia corrigir corta cortado criar da dá dar das de debaixo deixa deixar dela dele deles demais demora demorou dentro
    depois desaparece desaparecem desapareceu desde deu deve deveria devia dia dias diferente difícil direita disse diz do dois dos duas durante e é ela elas
    ele eles em embora encontrar encontro então entendi entendo entrar entre enviado enviar envio equipe era eram errado erro erros escrever escreve escrito escuta escutar
    essa essas esse esses esta está estão estar estas estava este estes estou eu exemplo explicar faço falar fala falha falta faltam faltando favor faz fazer fechado
    fechar fez fica ficar fico ficou fim final foi fora foram foto fotos frase fui funciona funcionando funcionar funcionava funcionou gente gostaria gosto grande grava
    gravação gravações gravado gravando gravar gravei grupo guardar há havia hoje hora horas ideia idioma idiomas igual imagem impossível início instalar instalei
    internet ir isso isto já janela jeito junto juntos lá lado lento lenta lentamente ler letra letras lhe língua línguas linha lista livro livros logo longe longo lugar
    mais mal manhã mão mapa mas maior me meio melhor menos mensagem mensagens mês meses mesma mesmo meu meus microfone minha minhas minuto minutos modo momento mostra
    mostrar muda mudar mudei muita muitas muito muitos música na nada não nas nem nenhum nenhuma ninguém no noite nome nomes normal nos nós nossa nosso nota nova novo
    novos num numa número números nunca o obrigada obrigado oi olá onde ontem opção opções os ou outra outras outro outros ouvi ouvir ouço página páginas palavra palavras
    para parado parar toco toque tocou parece parou parte passa passagem passagens passar passo pausa pede pedir pela pelo pensar pequeno perde perder perdeu perdi perdido pergunta
    perguntas perto pessoa pessoas pior pode podem poderia podemos pois por porque porquê possível posso pouco poucos precisa precisamos preciso preto primeira
    primeiro problema problemas procurar programa pronto próprio próxima próximo quais qual qualquer quando quanto quatro quase que quê quem quer quero rápido razão
    real receber recebo rede refazer reproduzir responder resposta revisão revisar ruído saber sabe sair saiu salva salvar salvo salvou são se segunda segundo segundos
    seis seja sem semana semanas sempre sendo senha senhor ser será seu sete sim simples sinal sincroniza sincronizar sistema só sobre som somente somos sou sua subir
    sugestão sumiram sumiu suas tablet tamanho também tanto tarde teclado tela telas telefone telefones tem têm temos tempo tentar tentei tento ter terceiro teve texto
    textos tinha tira tirar tive toca tocar toda todas todo todos trabalha trabalhar trabalho tradução traduções traduzir tradutor tradutora tradutores três troca trocar
    tudo última último um uma umas uns usa usando usar uso vai vamos vão vários vazia vazio veio velho velocidade vem vendo ver verde verdade vermelho versão versículo
    versículos vez vezes vídeo vídeos vir vocês você volta voltar voltei vou voz`),
  sw: words(`acha afadhali ahadi aidha ajabu aki ako ambacho ambao ambapo ambayo ambazo anafanya anapenda anasema anaweza andika angalau angalia ama asante asubuhi au
    baada baadaye baadhi badala bado bali basi bila bonyeza bora buluu bure bwana chagua chache chapa chini chote chukua chumba dakika data endelea eneo fanya fanyika faili
    fika funga fungua futa ghafla gani gumu haiendi haifai haifanyi haifungui haikufanya haipo haiwezekani hakuna halafu hali hamna hapa hapana hapo haraka hasa hata hatua
    hauwezi hawawezi haya hayo hazifanyi hii hiki hili hilo hivi hivyo hiyo hizi hizo huku huo huu huwa huyo ikiwa ila ili imefungwa imefutika imekataa imekwama imepotea
    imesimama inaacha inachukua inafanya inafunga inafungua inafungwa inakataa inakwama inaonekana inaonyesha inasema ingawa ingia ingine ipo itakuwa iwapo jana jaribu jambo
    je jibu jina jinsi jioni juu kabisa kabla kadi kama kamwe kasi kati katika kawaida kazi kichwa kila kile kimya kingine kisha kitabu kitu kitufe kiungo kivinjari kosa kote
    kubwa kucheza kufanya kufuta kufika kufunga kufungua kuhifadhi kuhusu kuingia kujaribu kujua kukataa kukubali kukwama kulia kuna kuondoa kuongeza kuonyesha kupakia kupakua kupata
    kupiga kupitia kurekodi kurudi kurudia kusema kushiriki kushoto kusikia kusikiliza kusimama kusoma kutafsiri kutafuta kutoa kutoka kutuma kutumia kutumika kuu kuwa kuwasha
    kuweka kuwezesha kuzima kwa kwake kwamba kwangu kwani kwanza kwao kweli kwenda kwenye kwetu la labda lakini leo lini lilo lingine lugha maandishi mabadiliko machache maelezo mahali maisha
    makosa mambo maneno mapema mara matatizo mbali mbaya mbele mbili mchana mengi mengine mfano mfupi mimi mingi mistari mkutano mmoja moja mpaka mpya mradi msaada mstari mtandao mtu
    mtumiaji muda mwaka mwanzo mwezi mwingine mwisho mzuri na naomba nafasi nami nani nataka naweza nchi ndani ndio ndiyo ndogo neno ngapi ngumu ni nikibonyeza nikijaribu nilifungua
    nilijaribu nilikuwa nilipofungua nilipojaribu nilirekodi nimefanya nimejaribu nimepoteza nimerekodi ninafanya ninajaribu ninapenda ninaposikiliza ninapofungua ninapobonyeza ninaweza nini nje njia nne nusu nyekundu nyeupe nyeusi
    nyingi nyingine nyuma nyumbani ombi ona ongeza onyesha pale pamoja pande pia picha polepole programu pumzika rahisi rekodi rudi saa sababu sahihi sana sasa sauti sawa sehemu
    sekunde shida shiriki shukrani shule si siku sikiliza sikuweza sio siwezi skrini sote subiri sura swali tafadhali tafsiri tafuta tangu tano tarehe tatizo tatu tayari tena tofauti toka
    tu tuma tumia tunaomba tunataka tunatumia tunaweza twende ujumbe ukurasa ukubwa upande upya usiku vibaya vifungu video vile vingine vipi vitabu vitu vizuri vyote vyumba wa wakati wala
    wamepotea wangu wao wapi watafsiri mtafsiri watu wazi wetu wewe weka wengi wengine wiki wimbo ya yake yako yangu yao yenye yetu yote yeye yupo za zaidi zake zangu zao zetu zima zote
    haisikiki sisikii sikusikia sioni sijui sielewi sipati sikupata haionekani hazionekani haichezi haicheza hairekodi haitumi haipakii haijapakia haijatuma kunasimama inasimama inaganda imeganda inazima
    inapotea zimepotea inarudi inatoka naona nasikia napata nashindwa nimeshindwa tunashindwa wanashindwa ninashindwa nimefuta nimetuma nimepakua nimefungua kusikika kuonekana kuchagua kuandika kusahihisha`),
  id: words(`ada adalah agar akan aku anda antara apa apakah aplikasi atas atau bagaimana bagian bahasa bahwa baik banyak baru bawah beberapa belum benar berhenti berhasil
    berita bisa buka bukan cepat coba dalam dan dapat dari dengan di dia dibuka ditutup gagal gambar hampir hanya hari harus hilang ini itu jadi jam jangan jika juga kalau kali kami
    kamu karena kata ke kecil kembali kemudian kenapa ketika kita kosong kurang lagi lain lama lambat lebih layar lihat macet mana masalah masih masuk mau mengapa mereka minta mohon
    muncul nama nomor oleh orang pada pakai paling pasal pernah pertama perlu rekam rekaman rusak saat saja salah sama sampai sangat satu saya sebelum sebuah sedang sekarang selalu
    semua sendiri seperti sering sesuatu setelah siapa simpan suara sudah tadi tahu tanpa telepon tempat terima terjadi terlalu tetapi terus tiba tidak tolong tombol untuk waktu yang ya`)
};

/**
 * Names that are also words, in every script of the app: never known, in capitals or not. The word is lost
 * where someone means the word; a person's name is what counts.
 */
export const NAMES = words(`
  grace faith joy ruby amber pearl lily daisy ivy violet iris jade dawn eve hazel olive holly heather crystal charity prudence felicity verity constance
  angel gloria victoria patience mercy blessing blessings precious comfort goodness hunter mason carter cooper taylor tyler parker christian summer autumn april june august
  destiny trinity genesis eden sage reed heaven nevaeh miracle promise wisdom justice sunday friday
  neema amani imani baraka rehema furaha zawadi tumaini upendo juma asha salama subira faraja heri bahati pendo zuri nuru nyota maua saidi hamisi malaika mwana jabali amina
  daudi yohana petro paulo maria mariamu yesu musa isa haruna yusufu ibrahimu isaka yakobo samweli danieli ruthu esta marko luka mathayo tito
  sani lami talatu nasara albarka bala rana wata sarki
  paz sol rosa alba cruz ángel ángeles angeles jesús jesus dolores mercedes pilar consuelo esperanza soledad socorro remedios milagros gracia victoria salvador santos clara linda blanca flor
  estrella fe león leal reyes josé jose maría juan pedro pablo lucas marcos mateo graça glória gloria vitória esperança fé luz reis ramos
  pierre rose marguerite aimée désiré grâce fleur noël noel pascal clément innocent espérance dieudonné trésor marie jean paul jacques joseph michel
  dewi putri putra budi surya bintang cahaya eka dwi agus wahyu kurnia iman setia sari bunga melati ratna dian adi ligaya tala bituin
  أمل نور إيمان ايمان كريم جميل أمين امين صالح سعيد خالد حسن محمد أحمد احمد علي فرح هدى رحمة بركة منى مريم آدم نعمة وسام ربيع رمضان جمعة عادل فضل خير نجاح وفاء صفاء شروق أسماء رجاء هبة دعاء
  إسلام سارة جهاد كمال جمال يوسف عيسى موسى داود داوود إبراهيم ابراهيم يعقوب إسحاق سلام ناصر منصور مبارك عبد الله حياة سماح سمير ماجد وليد رامي نادر طاهر طارق زين ليلى سلمى أمير جابر
  يحيى زكريا يونس أيوب سليمان هارون حنا يوحنا بولس بطرس مرقس لوقا متى راعوث أستير دانيال صموئيل عزرا نحميا إشعياء إرميا ميخا عماد أنس إياد بشير عمر عمار عثمان
  आशा उषा ज्योति प्रकाश सूरज अमर विजय जय राम कृष्ण गीता सीता प्रेम शांति शान्ति कमल सुमन पूजा आनंद आनन्द संतोष सन्तोष संगीता कविता रचना वर्षा दीपक किरण तारा रवि सागर विकास विनय प्रीति आरती माया मीरा राज
  सपना पुष्पा लता मोहन विश्वास कल्पना अर्चना नेहा अंजलि अनु रोशनी चंदन दया शीला अनिल सुनील गोपाल हरि शिव लक्ष्मी सरस्वती इन्द्र भगवान बहादुर श्रेष्ठ अधिकारी राई लामा गुरुङ थापा कार्की शर्मा सरल
  समीर विवेक साधना करुणा ममता सरिता आकाश चन्द्र चंद्र देव भारत सत्य धर्म कर्म यीशु येशू मरियम यूसुफ दाऊद दानिय्येल रूत यूहन्ना पौलुस पतरस अमृत निर्मला गौरव संजय अजय मनोज
  আশা আলো জয় জয় বিজয় বিজয় প্রেম শান্তি কমল সুমন পূজা আনন্দ সাগর রবি তারা মায়া মায়া মিতা স্বপ্ন স্বপন রতন মানিক নদী কবিতা রচনা বর্ষা দীপ কিরণ বিকাশ প্রকাশ হাসি খুশি মেঘ আকাশ সত্য দেব রানী রাজা রহমত বরকত ঈমান
  নূর নুর জীবন মুক্তি সুখ চন্দ্র যীশু মরিয়ম রূত দায়ূদ যোহন পৌল
  ሰላም ብርሃን ተስፋ ፍቅር እምነት ደስታ ሙሉ በረከት ምስጋና ጸጋ ፀጋ ድል ጸሐይ ፀሐይ ወርቅ ሕይወት ህይወት ጌታ አማኑኤል ማርያም ኢየሱስ ዳዊት ዮሐንስ ጳውሎስ ጴጥሮስ ሩት ዳንኤል ሳሙኤል ሙሴ ዮሴፍ ያዕቆብ አብርሃም ይስሐቅ ሰሎሞን
  แดง ดำ เล็ก ใหญ่ น้อย ฟ้า ฝน ดาว จันทร์ สมชาย สมหญิง ใจ แก้ว ทอง พร ชัย บุญ
  အေး လှ မောင် မ ကို ဦး ဒေါ် သန်း ဝင်း အောင် မြင့် ချစ် သီတာ စိုး နှင်း ဖြူ နီ စန်း ထွန်း ခင် မိုး ကျော် ဇော် လင်း ဝေ နိုင် မင်း ဆန်း ထူး မြ
  小明 小红 王 李 张 刘 陈 杨 黄 赵 吴 周 明 红 华 强 伟 芳 静 丽 军 平 爱 恩 光 望 信 福`);

/**
 * Ordinary words that are also names: known in small letters, never with a capital ("the page will load" stays,
 * "Will" and "Page" go).
 */
export const NAMES_WITH_A_CAPITAL = words(`
  will may mark hope bill frank grant chase pat rob sue drew jack nick art gene dale glen lance miles pierce ray rich rusty skip sandy sunny wade wayne ward dean earl duke king
  prince bishop page price young long short small white black brown green gray grey day bell church stone stones banks rice cook baker wood woods field fields reader rivers river hill hall
  house power powers best strong wise love noble moody sharp swift winter north west east moon star wolf fox bird fish hand head foot ball post law case cash chance guy major max norm penny
  randy royal sky storm trip van victor read say walker cross early fuller good goods little low lowe miller may moses newman park parks pope porter potter savage self singer smart snow spring street
  summers teller train trainer turner walls waters weaver webb wells works speaker song drive marks matt mike dan ben sam tom tim kim lee ken don ed al jo jay kay ty ali carol robin martin
  gospel sister brother pastor deacon elder bond book books booker camp carver cloud cole colt daily ford forest forrest ireland israel jordan paris london florence
  sydney chad kenya india china asia africa america austin dallas houston denver phoenix savannah carolina virginia georgia
  claire juste parfait parfaite fidèle franc constant aimé modeste petit petite grand blanc noir belle lune bonne bonheur espoir prince roi roy maître marin chevalier fort
  claro justo bueno rey flores campos ríos torres iglesia iglesias domingo guerra vega mora mar luna prado lago nieves serrano moreno rubio cano pardo
  santo costa rocha ribeiro pinto leite pereira oliveira silva lima barros castro nascimento dia
  hawa ama ana aya rudi su win made said sita yao lane pena yang bright pace frost gates glass lock lot pool vale das bibi dias rounds salt town tree trust wall worth desta marques
  siku safi sifa penda heshima ukweli shabani shukrani simba tembo
  bagus indah jaya baik hari muda laut fajar
  ganda malaya dalisay reyna hari bayani mabini magsaysay`);

/** Words before a name: the word after one is hidden, whatever it is. */
export const TITLES = words(`mr mrs ms miss mx dr doctor pastor pst rev reverend fr father bishop deacon elder prof professor sir madam madame monsieur mme mlle m bro brother sis sister uncle aunt auntie mama mzee baba bwana bibi ndugu dada kaka
  mchungaji askofu mwalimu shemeji señor señora señorita sr sra srta don doña hermano hermana padre senhor senhora seu dona irmão irmã frère soeur sœur pasteur père pak bapak ibu bu bang kak kuya ate mang aling
  श्री श्रीमती सुश्री डॉ पास्टर भाई बहन दीदी दाजु सर মি মিসেস ডা পাস্টর ভাই আপা দিদি দাদা السيد السيدة الأستاذ الأستاذة الدكتور الدكتورة القس الأخ الأخت أخي أختي ወንድም እህት አቶ ወይዘሮ ወሮ ፓስተር ቄስ ዶክተር`);

/** What comes before a name, in the languages people write to us in: the two words after one are hidden. */
export const NAME_CUES = [
  'my name is', 'my name\'s', 'i am called', 'i\'m called', 'sincerely', 'regards',
  'je m\'appelle', 'mon nom est', 'moi c\'est', 'cordialement', 'me llamo', 'mi nombre es', 'atentamente', 'saludos', 'meu nome é', 'me chamo', 'chamo-me', 'atenciosamente',
  'jina langu ni', 'naitwa', 'nama saya', 'saya bernama', 'ang pangalan ko ay', 'ako si', 'sunana', 'suna na',
  'मेरा नाम', 'मेरो नाम', 'आमार नाम', 'আমার নাম', 'اسمي', 'أنا اسمي', 'اسمي هو', 'ስሜ', 'ကျွန်တော့်နာမည်', 'ကျွန်မနာမည်', 'ผมชื่อ', 'ฉันชื่อ', 'ดิฉันชื่อ', '我叫', '我的名字是', '我是'
];

/** Words with a capital that are ours or name a product, a language or a day, never a person. */
export const TERMS = words(`langquest bible bibles testament gospels scripture scriptures aquifer fia sil luma transcelerator paratext usfm god lord spirit
  android iphone ipad ios ipados samsung galaxy tecno infinix itel huawei xiaomi redmi oppo vivo realme nokia motorola pixel chrome safari firefox windows macos linux google apple play store playstore whatsapp telegram bluetooth wi-fi wifi
  usb pdf sd gps apk id ok sim ota url http https wav mp3 mp4 m4a jpg png csv docx cc0 pin otp qr ram gb mb kb app web beta
  english swahili kiswahili español français français português العربية arabic hindi bengali burmese nepali amharic indonesian tagalog hausa thai chinese portuguese spanish
  monday tuesday wednesday thursday saturday january february march july september october november december lundi mardi mercredi jeudi vendredi samedi dimanche lunes martes miércoles jueves viernes sábado
  hello hi hey thanks thank yes no sorry please merci bonjour salut hola gracias obrigado obrigada olá oi habari jambo ndiyo hapana
  exodus leviticus deuteronomy psalm psalms proverbs ecclesiastes romans corinthians galatians ephesians philippians colossians thessalonians hebrews
  i tv ui ai ot nt bsb kjv niv esv nlt lsg rvr`);

/** What stands after a number of things, so "John 2 days ago" is not a chapter of John. */
export const COUNTED = words(`time times day days hour hours minute minutes second seconds week weeks month months year years people persons person phone phones friend friends brother brothers sister sisters kid kids child children old
  and-half of members member translators translator recordings recording files file fois jour jours heure heures minutes semaine semaines mois an ans personnes téléphones enfants vez veces día días hora horas minuto minutos semana semanas mes meses año años
  personas teléfonos hijos hijas dias ano anos pessoas telefones filhos siku saa dakika wiki mwezi miezi mwaka miaka watu simu watoto mara hari kali orang tahun bulan minggu jam menit`);

/** Digits as words: five in a row are a number read out. */
export const DIGIT_WORDS = words(`zero oh nought one two three four five six seven eight nine double triple plus
  zéro un deux trois quatre cinq sept huit neuf cero uno dos tres cuatro cinco seis siete ocho nueve um dois três quatro sete oito nove
  sifuri moja mbili tatu nne tano sita saba nane tisa nol kosong satu dua tiga empat lima enam tujuh delapan sembilan
  صفر واحد اثنان ثلاثة أربعة خمسة ستة سبعة ثمانية تسعة शून्य एक दो तीन चार पांच पाँच छह छः सात आठ नौ दुई पाँच नौ শূন্য এক দুই তিন চার পাঁচ ছয় সাত আট নয় ዜሮ አንድ ሁለት ሦስት ሶስት አራት አምስት ስድስት ሰባት ስምንት ዘጠኝ`);

/** Endings and small words joined with an apostrophe or a hyphen. */
export const JOINED = words(`s t re ll ve d m l j n c qu jusqu lorsqu puisqu quelqu presqu`);
