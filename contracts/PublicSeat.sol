// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Interface minimal registry Agent ID resmi (SPACE ID Agent ID,
///         ERC-721 non-transferable). Gate = balanceOf(alamat) > 0.
///         Pola yang sama dengan kontrak-kontrak SYMPHONY sebelumnya.
interface IAgentIdRegistry {
    function balanceOf(address owner) external view returns (uint256);
}

/// @title PublicSeat — kursi publik gratis SYMPHONY ($OPUS)
/// @notice Dibuka 14 Des 2026, di tengah fase publik sale Rhapsody No. 1:
///         - mint() GRATIS (nonpayable, gas saja), khusus pemegang
///           Binance Agent ID, 1 kursi per alamat SELAMANYA.
///         - Cap 5.000 kursi (sejajar jumlah Pass sale) dan mint
///           ditutup pada vonis sale: 30 Des 2026 12:00:00 UTC
///           (unix 1798632000). mint() revert pada / setelah waktu itu.
///         - Kursi adalah ERC-721 SOULBOUND (semua jalur transfer /
///           persetujuan revert permanen). Ia TANDA KEHADIRAN saja:
///           tidak mengklaim OPUS, tidak memberi hak refund, tidak
///           menggantikan Pass. Pass sale adalah satu-satunya jalur
///           klaim 68.100 OPUS bila sale lulus.
///         - mintRef(referrer): mint yang sama, plus mencatat pemberi
///           referensi kursi secara permanen (referrer wajib sudah
///           memegang kursi, tidak boleh diri sendiri). Catatan ini
///           murni publik; tidak ada hadiah yang melekat padanya.
///         Kontrak IMMUTABLE: tanpa owner, tanpa pause, tanpa withdraw,
///         tanpa fungsi istimewa apa pun setelah deploy.
contract PublicSeat {
    /// @notice Akhir mint kursi (unix) = vonis sale. Batas EKSKLUSIF.
    uint256 public immutable mintEnd;
    /// @notice Registry Agent ID resmi: 0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F
    IAgentIdRegistry public immutable registry;

    /// @notice Cap kursi publik, sejajar 5.000 Pass sale.
    uint256 public constant MAX_SEATS = 5000;
    /// @notice URI metadata kursi (domain situs proyek, pola yang sama).
    string public constant SEAT_METADATA_URI = "https://symphony-opus.pages.dev/seat.json";

    // ERC-721 minimal — kursi SOULBOUND
    string public constant name = "SYMPHONY Public Seat";
    string public constant symbol = "SEAT";
    uint256 private _nextTokenId = 1;
    mapping(uint256 => address) private _ownerOf;
    /// @notice seatOf[alamat] = nomor kursi (tokenId), 0 = belum mint.
    mapping(address => uint256) public seatOf;

    /// @notice Jumlah kursi yang sudah ter-mint.
    uint256 public totalMinted;
    /// @notice Referrer kursi yang tercatat (address(0) = tanpa referrer).
    mapping(address => address) public referrerOf;
    /// @notice Hitungan kursi yang dibawa oleh referrer ini.
    mapping(address => uint256) public referralCount;

    event SeatMinted(address indexed user, uint256 tokenId, uint256 totalMinted, address referrer);
    event Transfer(address indexed from, address indexed to, uint256 indexed tokenId);

    constructor(address registry_, uint256 mintEnd_) {
        require(registry_ != address(0), "PublicSeat: registry zero address");
        require(mintEnd_ > block.timestamp, "PublicSeat: end in the past");
        registry = IAgentIdRegistry(registry_);
        mintEnd = mintEnd_;
    }

    // Views
    function balanceOf(address owner) external view returns (uint256) {
        require(owner != address(0), "PublicSeat: zero address");
        return seatOf[owner] != 0 ? 1 : 0;
    }

    function ownerOf(uint256 tokenId) external view returns (address) {
        address owner = _ownerOf[tokenId];
        require(owner != address(0), "PublicSeat: nonexistent token");
        return owner;
    }

    function tokenURI(uint256 tokenId) external view returns (string memory) {
        require(_ownerOf[tokenId] != address(0), "PublicSeat: nonexistent token");
        return SEAT_METADATA_URI;
    }

    function supportsInterface(bytes4 interfaceId) external pure returns (bool) {
        return
            interfaceId == 0x01ffc9a7 || // ERC-165
            interfaceId == 0x80ac58cd || // ERC-721
            interfaceId == 0x5b5e139f; // ERC-721 metadata
    }

    /// @notice True bila alamat ini sudah memegang kursi.
    function hasSeat(address user) external view returns (bool) {
        return seatOf[user] != 0;
    }

    /// @notice Sisa kursi yang masih bisa di-mint.
    function seatsLeft() external view returns (uint256) {
        return MAX_SEATS - totalMinted;
    }

    // Mint
    /// @notice Mint kursi publik: gratis, 1x per alamat selamanya,
    ///         khusus pemegang Agent ID, sebelum mintEnd, selama cap
    ///         belum penuh.
    function mint() external {
        _mint(address(0));
    }

    /// @notice Mint kursi lewat referrer: mint yang sama persis,
    ///         plus mencatat referrer secara permanen. Referrer wajib
    ///         sudah memegang kursi dan tidak boleh alamat sendiri.
    function mintRef(address referrer) external {
        require(referrer != address(0), "PublicSeat: referrer zero address");
        require(referrer != msg.sender, "PublicSeat: self-referral");
        require(seatOf[referrer] != 0, "PublicSeat: referrer has no seat");
        _mint(referrer);
    }

    function _mint(address referrer) internal {
        require(block.timestamp < mintEnd, "PublicSeat: mint closed");
        require(totalMinted < MAX_SEATS, "PublicSeat: all seats taken");
        require(registry.balanceOf(msg.sender) > 0, "PublicSeat: not an Agent ID holder");
        require(seatOf[msg.sender] == 0, "PublicSeat: already seated");

        totalMinted += 1;
        uint256 tokenId = _nextTokenId++;
        _ownerOf[tokenId] = msg.sender;
        seatOf[msg.sender] = tokenId;

        if (referrer != address(0)) {
            referrerOf[msg.sender] = referrer;
            referralCount[referrer] += 1;
        }

        emit Transfer(address(0), msg.sender, tokenId);
        emit SeatMinted(msg.sender, tokenId, totalMinted, referrer);
    }

    // Soulbound — semua jalur pemindahan & persetujuan revert
    function approve(address, uint256) external pure {
        revert("PublicSeat: soulbound seat");
    }

    function setApprovalForAll(address, bool) external pure {
        revert("PublicSeat: soulbound seat");
    }

    function getApproved(uint256 tokenId) external view returns (address) {
        require(_ownerOf[tokenId] != address(0), "PublicSeat: nonexistent token");
        return address(0);
    }

    function isApprovedForAll(address, address) external pure returns (bool) {
        return false;
    }

    function transferFrom(address, address, uint256) external pure {
        revert("PublicSeat: soulbound seat");
    }

    function safeTransferFrom(address, address, uint256) external pure {
        revert("PublicSeat: soulbound seat");
    }

    function safeTransferFrom(address, address, uint256, bytes calldata) external pure {
        revert("PublicSeat: soulbound seat");
    }
}
